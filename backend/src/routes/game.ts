import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCanWager } from "../middleware/responsibleGaming.js";
import { AppError } from "../middleware/errorHandler.js";
import { moneyPathRateLimit } from "../middleware/attestationRateLimit.js";
import { generateClientSeed, generateDeck, picker } from "../services/videoPoker.js";
import { CLIENT_SEED_MESSAGE, CLIENT_SEED_RE, consumeServerSeed, expectedServerSeedHashSchema, prismaChainStore } from "../services/serverSeedChain.js";
import { currentTable, pokerSettings } from "../services/pokerSettings.js";
import { COIN_VALUES, MAX_COINS, MAX_STAKE, MODES, dealTimes, drawRound, gameOf, playId, readPlayId, rulesFor, type Play, type Rules } from "../videopoker/engine.js";
import { signBalance } from "../services/balanceSigning.js";
import { lockLedger, recordSettledRound } from "../services/playRecord.js";
import { queueAnalytics } from "../services/analyticsService.js";
import {
  MAX_CASHOUT_COINS,
  MIN_CASHOUT_COINS,
  attestationFromHeaders,
  performCashout,
} from "../services/cashoutService.js";
import type { HandRecord } from "../types/index.js";

const router = Router();

const HAND = 0; // one hand per session: afterwards its seed is public

/** The rules a session was opened with. 409 for a session of another game. */
function rulesOf(gameType: string): { play: Play; rules: Rules } {
  const play = readPlayId(gameType);
  const rules = play && rulesFor(play);
  if (!rules) throw new AppError(409, "Not a video poker session.");
  return { play, rules };
}

/** Refuse a bet under a pay table that is no longer the one on offer, or on a closed game. */
async function requireOffered(play: Pick<Play, "game" | "table">): Promise<void> {
  const now = await currentTable(play.game);
  if (!now?.open) throw new AppError(409, "This game is closed at the moment.", { code: "GAME_CLOSED" });
  if (now.table !== play.table) throw new AppError(409, "The pay table has changed. Look at the new pays before you bet.", { code: "PAY_TABLE_CHANGED" });
}

const carryKey = (p: Pick<Play, "game" | "lines" | "coinValue">) => `${p.game}:${p.lines}:${p.coinValue}`;
const none = (lines: number) => new Array<number>(lines).fill(1);

// GET /game/poker: which pay table each video poker game uses now, and which are open.
router.get("/poker", async (_req, res, next) => {
  try {
    res.json({ games: await pokerSettings() });
  } catch (err) {
    next(err);
  }
});

// GET /game/carry: the Carry X multipliers waiting for this player's next hands.
const carrySchema = z.object({ game: z.string().max(40), lines: z.coerce.number().int().min(1).max(10), coinValue: z.coerce.number().int().min(1).max(100) });
router.get("/carry", requireAuth, async (req, res, next) => {
  try {
    const q = carrySchema.parse(req.query);
    const row = await prisma.pokerCarry.findUnique({ where: { userId_key: { userId: req.user!.userId, key: carryKey(q) } } });
    res.json({ times: row?.times ?? none(q.lines) });
  } catch (err) {
    next(err);
  }
});

// GET /game/open: a hand that was dealt and paid for but not finished, so that a closed browser or a dead battery does
// not lose it.
router.get("/open", requireAuth, async (req, res, next) => {
  try {
    const s = await prisma.gameSession.findFirst({
      where: { userId: req.user!.userId, state: "AWAITING_DRAW", gameType: { startsWith: "vp:" } },
      orderBy: { createdAt: "desc" },
    });
    if (!s) return void res.json({ hand: null });
    const hand = (s.hands as unknown as HandRecord[])[0]!;
    res.json({ hand: { sessionId: s.id, ...readPlayId(s.gameType)!, stake: s.betAmount, serverSeedHash: s.serverSeedHash, clientSeed: s.clientSeed, dealtCards: hand.deck, times: hand.times } });
  } catch (err) {
    next(err);
  }
});

// POST /game/start-session
const startSchema = z.object({
  game: z.string().max(40).default("jacks-or-better"),
  // The pay table the player is looking at. Left out: whichever is on offer.
  table: z.string().max(40).optional(),
  mode: z.enum(MODES.map((m) => m.id) as [Play["mode"], ...Play["mode"][]]).default("hands"),
  lines: z.number().int().min(1).max(100).default(1),
  coins: z.number().int().min(1).max(MAX_COINS),
  coinValue: z.number().int().refine((v) => (COIN_VALUES as readonly number[]).includes(v), `coinValue must be one of ${COIN_VALUES.join(", ")}`).default(1),
  clientSeed: z.string().regex(CLIENT_SEED_RE, CLIENT_SEED_MESSAGE).optional(),
  expectedServerSeedHash: expectedServerSeedHashSchema,
});

router.post("/start-session", requireAuth, requireCanWager, async (req, res, next) => {
  try {
    const { clientSeed: clientSeedOverride, expectedServerSeedHash, table, ...bet } = startSchema.parse(req.body);
    const userId = req.user!.userId;
    if (!gameOf(bet.game)) throw new AppError(400, "No such video poker game");
    const play: Play = { ...bet, table: table ?? (await currentTable(bet.game))!.table };
    await requireOffered(play);
    const rules = rulesFor(play);
    if (!rules) throw new AppError(400, `That bet is not offered. The most a hand can cost is ${MAX_STAKE} coins.`);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { coinBalance: true },
    });
    if (!user) throw new AppError(404, "User not found");
    if (user.coinBalance < rules.stake) throw new AppError(402, "Insufficient coin balance");

    // Consume the pre-committed server seed from the user's chain (FABLE-2026-07
    // H-2). serverSeedHash for this session was published as nextServerSeedHash
    // in the previous session, so it was fixed before this clientSeed exists.
    const { serverSeed, serverSeedHash, nextServerSeedHash } = await consumeServerSeed(prismaChainStore, userId, expectedServerSeedHash);
    const clientSeed = clientSeedOverride ?? generateClientSeed();

    // The pay table is part of the game type, so the hand is always settled by the
    // rules it was dealt under, and the play record says which they were.
    const session = await prisma.gameSession.create({
      data: { userId, betAmount: rules.stake, serverSeed, serverSeedHash, clientSeed, gameType: playId(play) },
    });

    res.status(201).json({
      sessionId: session.id,
      gameType: session.gameType,
      table: play.table,
      stake: rules.stake,
      serverSeedHash,
      clientSeed,
      // Commitment for the NEXT session's server seed (H-2 chain continuity).
      nextServerSeedHash,
    });
  } catch (err) {
    next(err);
  }
});

// POST /game/deal
router.post("/deal", requireAuth, requireCanWager, async (req, res, next) => {
  try {
    const { sessionId } = z.object({ sessionId: z.string() }).parse(req.body);
    const userId = req.user!.userId;

    const session = await prisma.gameSession.findUnique({ where: { id: sessionId } });
    if (!session || session.userId !== userId) throw new AppError(404, "Session not found");
    // Cross-game guard: every other game has its own routes.
    const { play, rules } = rulesOf(session.gameType);
    if (session.state !== "ACTIVE") throw new AppError(409, "Session is not in ACTIVE state");

    const hands = session.hands as unknown as HandRecord[];

    // SECURITY (FABLE-2026-07 C-1): one hand per session. A session's serverSeed is
    // revealed to the client in the /draw response (needed for provably-fair
    // verification). After the seed is public, dealing another hand on the SAME
    // session would let the player compute the entire upcoming deck
    // (generateDeck(serverSeed, clientSeed, handNumber)) BEFORE choosing holds —
    // i.e. guaranteed wins. The official client already starts a fresh session per
    // hand ("PLAY AGAIN" -> start-session), so this only removes an unused,
    // exploitable code path. Multi-hand sessions would require per-hand seed
    // rotation with chained commitments (see docs/FABLE_SECURITY_AUDIT_JULY2026.md).
    if (hands.length >= 1) {
      throw new AppError(409, "This session already played its hand. Start a new session for the next hand.");
    }

    // A session opened under a better pay table must not be kept back for later.
    await requireOffered(play);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { coinBalance: true },
    });
    if (!user) throw new AppError(404, "User not found");
    if (user.coinBalance < session.betAmount) throw new AppError(402, "Insufficient coin balance");

    const dealt = generateDeck(session.serverSeed, session.clientSeed, HAND, rules.game.deck).slice(0, 5);
    let times = none(rules.lines);
    if (rules.mode.id === "times") times.fill(dealTimes(picker(session.serverSeed, session.clientSeed, HAND)));

    // Atomic conditional decrement closes the race window between the read above
    // and the write here. Without the `coinBalance: { gte: betAmount }` guard,
    // parallel /game/deal calls could each see sufficient balance and all decrement,
    // taking the balance negative.
    //
    // Session claim (one deal per session): a single conditional UPDATE that
    // requires state='ACTIVE' AND hands='[]'. Without it, N parallel /deal calls
    // on one session all passed the read-side checks above and each debited
    // betAmount for the same hand. A loser queued on the row lock re-evaluates
    // the predicate against the winner's committed row (hands=[hand]) → 0 rows → 409.
    let claimLost = false;
    try {
      await prisma.$transaction(async (tx) => {
        await lockLedger(tx, userId);
        if (rules.mode.id === "carry") {
          // Taken off the shelf as they are used: two hands open at once cannot both have them.
          const where = { userId_key: { userId, key: carryKey(play) } };
          const row = await tx.pokerCarry.findUnique({ where });
          if (row) {
            times = row.times;
            await tx.pokerCarry.delete({ where });
          }
        }
        const hand: HandRecord = { handNumber: HAND, deck: dealt, times, holds: [], rank: null, payout: 0 };
        const claimed = await tx.$executeRaw`
          UPDATE "GameSession"
          SET "state" = 'AWAITING_DRAW', "hands" = ${JSON.stringify([hand])}::jsonb, "updatedAt" = NOW()
          WHERE "id" = ${sessionId} AND "userId" = ${userId}
            AND "state" = 'ACTIVE' AND "hands" = '[]'::jsonb`;
        if (claimed !== 1) {
          claimLost = true;
          throw Object.assign(new Error("claim lost"), { code: "P2025" });
        }
        const updated = await tx.user.update({
          where: { id: userId, coinBalance: { gte: session.betAmount } },
          data: { coinBalance: { decrement: session.betAmount } },
          select: { coinBalance: true },
        });
        await tx.transaction.create({
          data: {
            userId,
            type: "GAME_LOSS",
            coinDelta: -session.betAmount,
            balanceAfter: updated.coinBalance,
            sessionId,
          },
        });
      });
    } catch (e) {
      if (claimLost) throw new AppError(409, "This session already played its hand. Start a new session for the next hand.");
      if ((e as { code?: string }).code === "P2025") {
        // The conditional update found no matching row → balance dropped below
        // betAmount in a parallel call between our read and write.
        throw new AppError(402, "Insufficient coin balance");
      }
      throw e;
    }

    res.json({
      handNumber: HAND,
      dealtCards: dealt,
      times,
      serverSeedHash: session.serverSeedHash,
    });
  } catch (err) {
    next(err);
  }
});

// POST /game/draw
const drawSchema = z.object({
  sessionId: z.string(),
  holds: z.array(z.boolean()).length(5),
});

/** The hand as the draw settles it: the same every time it is worked out. */
function settle(session: { serverSeed: string; clientSeed: string }, rules: Rules, holds: boolean[], times: number[]) {
  const deck = generateDeck(session.serverSeed, session.clientSeed, HAND, rules.game.deck);
  const round = drawRound(rules, deck, holds, times, picker(session.serverSeed, session.clientSeed, HAND));
  const lines = round.lines.map((l) => ({ cards: l.cards, rank: rules.game.rows[l.row]?.code ?? "LOSE", times: l.times, win: l.win, next: l.next }));
  return { drawnCards: lines[0]!.cards, holds, rank: lines[0]!.rank, payout: round.total, lines, window: round.window, serverSeed: session.serverSeed };
}

// GET /game/settled/:sessionId: a finished hand once more, for a player whose answer to /draw was lost on the way.
router.get("/settled/:sessionId", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const session = await prisma.gameSession.findUnique({ where: { id: String(req.params.sessionId) }, include: { user: { select: { coinBalance: true } } } });
    if (!session || session.userId !== userId) throw new AppError(404, "Session not found");
    const { rules } = rulesOf(session.gameType);
    const hand = (session.hands as unknown as HandRecord[])[0];
    // The seed is in the answer, so only a hand that has been drawn and paid may be asked for.
    if (!hand || hand.rank === null || session.state === "AWAITING_DRAW") throw new AppError(409, "This hand is not finished");
    res.json({ ...settle(session, rules, hand.holds, hand.times), ...signBalance(userId, session.user.coinBalance) });
  } catch (err) {
    next(err);
  }
});

router.post("/draw", requireAuth, async (req, res, next) => {
  try {
    const { sessionId, holds } = drawSchema.parse(req.body);
    const userId = req.user!.userId;

    const session = await prisma.gameSession.findUnique({ where: { id: sessionId } });
    if (!session || session.userId !== userId) throw new AppError(404, "Session not found");
    const { play, rules } = rulesOf(session.gameType);
    if (session.state !== "AWAITING_DRAW") throw new AppError(409, "Session is not awaiting draw");

    const hands = session.hands as unknown as HandRecord[];
    const currentHand = hands[hands.length - 1];
    if (!currentHand) throw new AppError(500, "No active hand found");

    const answer = settle(session, rules, holds, currentHand.times);
    const { lines, payout, rank } = answer;

    currentHand.holds = holds;
    currentHand.rank = rank;
    currentHand.payout = payout;

    // Atomic conditional session transition: prevents parallel /draw calls
    // from both passing the AWAITING_DRAW check above and both paying out
    // (would have been a double-payout exploit). The session.update's where
    // clause includes `state: "AWAITING_DRAW"` so only the first request
    // succeeds; the second hits P2025 and returns 409.
    let updatedUser: { coinBalance: number };
    try {
      const result = await prisma.$transaction(async (tx) => {
        const now = await lockLedger(tx, userId);
        await tx.gameSession.update({
          where: { id: sessionId, state: "AWAITING_DRAW" },
          data: {
            state: "ACTIVE",
            hands: hands as unknown as object[],
            totalPayout: { increment: payout },
          },
        });
        const u = await tx.user.update({
          where: { id: userId },
          data: { coinBalance: { increment: payout } },
          select: { coinBalance: true },
        });
        if (rules.mode.id === "carry") {
          const key = carryKey(play), next = lines.map((l) => l.next);
          await tx.pokerCarry.upsert({ where: { userId_key: { userId, key } }, create: { userId, key, times: next }, update: { times: next } });
        }
        if (payout > 0) {
          await tx.transaction.create({
            data: {
              userId,
              type: "GAME_WIN",
              coinDelta: payout,
              balanceAfter: u.coinBalance,
              sessionId,
            },
          });
        }
        await recordSettledRound(tx, session, { stake: session.betAmount, payout, settledAt: now });
        return u;
      });
      updatedUser = result;
    } catch (e) {
      if ((e as { code?: string }).code === "P2025") {
        // Another /draw call won the race — session is no longer AWAITING_DRAW.
        throw new AppError(409, "Session draw already resolved");
      }
      throw e;
    }

    // Non-blocking — analytics should never block game play
    queueAnalytics(userId, { type: "game_result", win: payout > 0 });

    res.json({ ...answer, ...signBalance(userId, updatedUser.coinBalance) });
  } catch (err) {
    next(err);
  }
});

// POST /game/cashout — legacy session-anchored cashout. Kept for backward
// compatibility (older mobile builds open an empty roulette session just to
// cash out); new clients use POST /wallet/cashout. Both share
// services/cashoutService.ts, so limits, gates, atomicity and minting are
// identical. The anchor must be an ACTIVE session of a real game type —
// internal "wallet-cashout" rows are rejected, and so is a session whose round is
// still being played.
const cashoutSchema = z.object({
  sessionId: z.string().min(1).max(64),
  coinsToCashout: z.number().int().min(MIN_CASHOUT_COINS).max(MAX_CASHOUT_COINS),
});

router.post("/cashout", requireAuth, moneyPathRateLimit, async (req, res, next) => {
  try {
    const { sessionId, coinsToCashout } = cashoutSchema.parse(req.body);
    const userId = req.user!.userId;
    const r = await performCashout({
      userId,
      coinsToCashout,
      anchor: { kind: "session", sessionId },
      ip: req.ip,
      attestation: attestationFromHeaders(req),
    });
    res.status(202)
      .header("X-Cashout-Remaining", String(r.remainingToday))
      .json({ voucherId: r.voucherId, mintStatus: r.mintStatus, ...signBalance(userId, r.postBalance) });
  } catch (err) {
    next(err);
  }
});

export default router;
