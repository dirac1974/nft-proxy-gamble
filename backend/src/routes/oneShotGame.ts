import { randomBytes } from "crypto";
import { Router } from "express";
import type { GameSession } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { requireCanWager } from "../middleware/responsibleGaming.js";
import { queueAnalytics } from "../services/analyticsService.js";
import { signBalance } from "../services/balanceSigning.js";
import { lockLedger, recordSettledRound } from "../services/playRecord.js";
import { CLIENT_SEED_MESSAGE, CLIENT_SEED_RE, consumeServerSeed, expectedServerSeedHashSchema, prismaChainStore } from "../services/serverSeedChain.js";

// Routes for a game whose whole round is one request: place bets, resolve,
// reveal the seed. POST /start-session commits the seed; POST /play settles.

const NONCE = 0; // one round per session: afterwards the seed is public

export interface OneShotRound {
  totalWagered: number;
  totalReturn: number;
  /** Game-specific fields for the response and the stored hand. */
  outcome: Record<string, unknown>;
}

export interface OneShotGame<B> {
  gameType: string;
  label: string;
  bets: z.ZodType<B[]>;
  maxTotal: number;
  /** Anything the player must see before betting. */
  preview?: (session: { serverSeedHash: string; clientSeed: string }, nonce: number) => Record<string, unknown>;
  /** Pure. Throw AppError(400) for bets the schema cannot rule out. */
  resolve: (session: { serverSeed: string; serverSeedHash: string; clientSeed: string }, nonce: number, bets: B[]) => OneShotRound;
}

const startSchema = z.object({
  clientSeed: z.string().regex(CLIENT_SEED_RE, CLIENT_SEED_MESSAGE).optional(),
  expectedServerSeedHash: expectedServerSeedHashSchema,
});

export function oneShotGame<B extends { amount: number }>(game: OneShotGame<B>): Router {
  const router = Router();

  router.post("/start-session", requireAuth, requireCanWager, async (req, res, next) => {
    try {
      const body = startSchema.parse(req.body);
      const userId = req.user!.userId;
      const { serverSeed, serverSeedHash, nextServerSeedHash } = await consumeServerSeed(prismaChainStore, userId, body.expectedServerSeedHash);
      const clientSeed = body.clientSeed ?? randomBytes(16).toString("hex");
      const session = await prisma.gameSession.create({
        data: { userId, gameType: game.gameType, betAmount: 0, serverSeed, serverSeedHash, clientSeed },
      });
      res.status(201).json({
        sessionId: session.id,
        gameType: game.gameType,
        serverSeedHash,
        clientSeed,
        nextServerSeedHash,
        nonce: NONCE,
        ...game.preview?.({ serverSeedHash, clientSeed }, NONCE),
      });
    } catch (err) {
      next(err);
    }
  });

  const playSchema = z.object({ sessionId: z.string(), bets: game.bets });

  router.post("/play", requireAuth, requireCanWager, async (req, res, next) => {
    try {
      const { sessionId, bets } = playSchema.parse(req.body);
      const userId = req.user!.userId;
      const session = await prisma.gameSession.findUnique({ where: { id: sessionId } });
      if (!session || session.userId !== userId) throw new AppError(404, "Session not found");
      if (session.gameType !== game.gameType) throw new AppError(409, `Not a ${game.label} session`);
      if (session.state !== "ACTIVE" || (session.hands as unknown[]).length > 0) {
        throw new AppError(409, "This session has already been played. Start a new session for the next round.");
      }

      const totalWagered = bets.reduce((a, b) => a + b.amount, 0);
      if (totalWagered > game.maxTotal) throw new AppError(400, `Total wager exceeds ${game.maxTotal} coins`);
      const round = game.resolve(session, NONCE, bets);
      const balance = await settle(session, round);
      queueAnalytics(userId, { type: "game_result", win: round.totalReturn > 0 });

      res.json({
        ...round.outcome,
        totalWagered: round.totalWagered,
        totalReturn: round.totalReturn,
        netProfit: round.totalReturn - round.totalWagered,
        serverSeed: session.serverSeed,
        serverSeedHash: session.serverSeedHash,
        clientSeed: session.clientSeed,
        nonce: NONCE,
        ...signBalance(userId, balance),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

/** Debit, credit, store and record the round in one transaction. Returns the new balance. */
async function settle(session: GameSession, round: OneShotRound): Promise<number> {
  const { id: sessionId, userId } = session;
  const { totalWagered, totalReturn } = round;
  return prisma.$transaction(async (tx) => {
    const now = await lockLedger(tx, userId);
    // Claim and store the round in one statement. A parallel request for the same
    // session waits on the row lock, then finds hands no longer empty.
    const hand = JSON.stringify([{ nonce: NONCE, totalWagered, totalReturn, ...round.outcome }]);
    const claimed = await tx.$executeRaw`
      UPDATE "GameSession"
      SET "hands" = ${hand}::jsonb, "totalPayout" = "totalPayout" + ${totalReturn}, "updatedAt" = NOW()
      WHERE "id" = ${sessionId} AND "userId" = ${userId} AND "state" = 'ACTIVE' AND "hands" = '[]'::jsonb`;
    if (claimed !== 1) throw new AppError(409, "This session has already been played. Start a new session for the next round.");

    // The User row is locked, so this read cannot go stale before the write.
    const { coinBalance } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coinBalance: true } });
    if (coinBalance < totalWagered) throw new AppError(402, "Insufficient coin balance");
    const afterBet = coinBalance - totalWagered;
    const balance = afterBet + totalReturn;
    await tx.transaction.create({ data: { userId, type: "GAME_LOSS", coinDelta: -totalWagered, balanceAfter: afterBet, sessionId } });
    if (totalReturn > 0) {
      await tx.transaction.create({ data: { userId, type: "GAME_WIN", coinDelta: totalReturn, balanceAfter: balance, sessionId } });
    }
    await tx.user.update({ where: { id: userId }, data: { coinBalance: balance } });
    await recordSettledRound(tx, session, { stake: totalWagered, payout: totalReturn, settledAt: now });
    return balance;
  });
}
