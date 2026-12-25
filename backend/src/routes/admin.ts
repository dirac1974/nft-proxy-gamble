import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { manualRefund } from "../services/mintWorker.js";
import { getMinterChain } from "../services/mintOrchestrator.js";
import { changePokerSettings, pokerSettings, tableNearest } from "../services/pokerSettings.js";
import { GAMES } from "../videopoker/catalogue.js";
import { gameOf, tableOf } from "../videopoker/engine.js";

const router = Router();

// FABLE-2026-07 H-3: admin authority is decided by the DB `User.isAdmin` column,
// NEVER by a self-asserted JWT claim. Previously `requireAdmin` trusted
// `req.user.isAdmin`, but nothing ever set that claim server-side and there was
// no server-side role — so anyone who could forge/leak a token (see C-3) could
// self-grant admin. Now the token only identifies *who* you are; whether you are
// an admin is looked up fresh from the database on every request.
function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    void (async () => {
      try {
        const userId = req.user?.userId;
        if (!userId) {
          res.status(401).json({ error: "Unauthenticated" });
          return;
        }
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { isAdmin: true },
        });
        if (!user?.isAdmin) {
          res.status(403).json({ error: "Admin access required" });
          return;
        }
        next();
      } catch (err) {
        next(err);
      }
    })();
  });
}

// Append-only audit record of a privileged admin action (FABLE-2026-07 H-3).
// Fire-and-forget: an audit-write failure must never break the admin operation
// itself, but it is logged loudly so a missing trail is detectable.
async function logAdminAction(
  adminUserId: string,
  action: string,
  targetUserId: string | null,
  detail: Prisma.InputJsonValue,
  ip: string | undefined,
): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: { adminUserId, action, targetUserId, detail, ip: ip ?? null },
    });
  } catch (err) {
    console.error("[admin-audit] failed to record action", action, adminUserId, err);
  }
}

// GET /admin/flagged-users?riskLevel=MEDIUM&page=0&limit=50
const querySchema = z.object({
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "BLOCKED"]).optional(),
  page: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

router.get("/flagged-users", requireAdmin, async (req, res, next) => {
  try {
    const { riskLevel, page, limit } = querySchema.parse(req.query);

    type RL = "LOW" | "MEDIUM" | "HIGH" | "BLOCKED";
    const where = riskLevel
      ? { riskLevel: riskLevel as RL }
      : { riskLevel: { in: ["MEDIUM", "HIGH", "BLOCKED"] as RL[] } };

    const [rows, total] = await Promise.all([
      prisma.userAnalytics.findMany({
        where,
        include: { user: { select: { walletAddress: true, createdAt: true } } },
        orderBy: [{ riskLevel: "desc" }, { lastEvaluatedAt: "desc" }],
        skip: page * limit,
        take: limit,
      }),
      prisma.userAnalytics.count({ where }),
    ]);

    // Reading flagged users exposes wallet addresses + risk data — a privileged
    // read, so it is audited too (who looked at whom, and with what filter).
    await logAdminAction(
      req.user!.userId,
      "read-flagged-users",
      null,
      { riskLevel: riskLevel ?? "ALL", page, limit, returned: rows.length },
      req.ip,
    );

    res.json({
      total,
      page,
      limit,
      users: rows.map((r) => ({
        userId: r.userId,
        walletAddress: r.user.walletAddress,
        riskLevel: r.riskLevel,
        riskFlags: r.riskFlags,
        cashoutsToday: r.cashoutsToday,
        coinsAddedLastHour: r.coinsAddedLastHour,
        handsLastHour: r.handsLastHour,
        winsLastHour: r.winsLastHour,
        lastEvaluatedAt: r.lastEvaluatedAt,
        accountCreatedAt: r.user.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// POST /admin/users/:userId/set-risk — manual override
const setRiskSchema = z.object({
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "BLOCKED"]),
  reason: z.string().min(1),
});

router.post("/users/:userId/set-risk", requireAdmin, async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { riskLevel, reason } = setRiskSchema.parse(req.body);

    const updated = await prisma.userAnalytics.upsert({
      where: { userId },
      create: {
        userId,
        riskLevel,
        riskFlags: [`manual_override:${reason}`],
      },
      update: {
        riskLevel,
        riskFlags: { push: `manual_override:${reason}` },
      },
    });

    // Overriding a user's risk level can unblock a flagged account — a
    // sensitive, abuse-prone action, so it is always audited.
    await logAdminAction(
      req.user!.userId,
      "set-risk",
      userId,
      { riskLevel, reason },
      req.ip,
    );

    res.json({ userId, riskLevel: updated.riskLevel });
  } catch (err) {
    // Prisma P2025 = record not found; still handled by upsert above, so this is a fallthrough
    if ((err as { code?: string }).code === "P2025") {
      next(new AppError(404, "User not found"));
      return;
    }
    next(err);
  }
});

// POST /admin/vouchers/:voucherId/refund — ops decision to abandon a mint that
// is stuck on a non-terminal condition (e.g. contract paused for hours, or a
// MANUAL_REVIEW voucher). Refunds only when the chain proves the voucher can no
// longer mint (sessionId unused, every nonce used for it consumed).
const refundSchema = z.object({ reason: z.string().min(3).max(300) });

router.post("/vouchers/:voucherId/refund", requireAdmin, async (req, res, next) => {
  try {
    const { voucherId } = req.params;
    const { reason } = refundSchema.parse(req.body);
    const outcome = await manualRefund(voucherId, reason, getMinterChain());
    await logAdminAction(req.user!.userId, "refund-voucher", null, { voucherId, reason, outcome }, req.ip);
    if (outcome === "NO_CHAIN") throw new AppError(503, "Chain not configured; cannot verify voucher is unminted");
    if (outcome === "NOT_REFUNDABLE") throw new AppError(409, "Voucher is not in a refundable state");
    if (outcome === "NOT_SAFE") throw new AppError(409, "A mint transaction for this voucher may still land; retry later");
    res.json({ voucherId, outcome });
  } catch (err) {
    next(err);
  }
});

// ---- Video poker pay tables ----
// An operator picks one of the tables in videopoker/catalogue.ts for each game.
// Pays cannot be typed in: every table on offer has an exact, tested return.

// GET /admin/me: may this account open the admin area?
router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: { isAdmin: true } });
    res.json({ isAdmin: user?.isAdmin === true });
  } catch (err) {
    next(err);
  }
});

router.get("/video-poker", requireAdmin, async (_req, res, next) => {
  try {
    const rows = await prisma.adminAuditLog.findMany({ where: { action: "set-poker-table" }, orderBy: { createdAt: "desc" }, take: 60, include: { admin: { select: { walletAddress: true } } } });
    res.json({ games: await pokerSettings(), history: rows.map((r) => ({ at: r.createdAt, by: r.admin.walletAddress.toLowerCase(), ...(r.detail as object) })) });
  } catch (err) {
    next(err);
  }
});

const pokerChangeSchema = z.object({ table: z.string().max(40).optional(), open: z.boolean().optional() }).refine((c) => c.table !== undefined || c.open !== undefined, "Nothing to change");

// PUT /admin/video-poker/:game { table?, open? }
router.put("/video-poker/:game", requireAdmin, async (req, res, next) => {
  try {
    const change = pokerChangeSchema.parse(req.body);
    const game = gameOf(req.params.game);
    if (!game) throw new AppError(404, "No such video poker game");
    if (change.table !== undefined && !tableOf(game, change.table)) throw new AppError(400, `${game.name} has no such pay table`);
    res.json({ games: await changePokerSettings(req.user!.userId, [{ game: game.id, ...change }], req.ip) });
  } catch (err) {
    next(err);
  }
});

// POST /admin/video-poker/return { target: 0.97 }: give every game its best table that returns no more than the target.
router.post("/video-poker/return", requireAdmin, async (req, res, next) => {
  try {
    const { target } = z.object({ target: z.number().min(0.9).max(1.02) }).parse(req.body);
    res.json({ games: await changePokerSettings(req.user!.userId, GAMES.map((g) => ({ game: g.id, table: tableNearest(g, target) })), req.ip) });
  } catch (err) {
    next(err);
  }
});

export default router;
