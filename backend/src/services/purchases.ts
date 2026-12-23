import { keccak256, toUtf8Bytes } from "ethers";
import { prisma } from "../db/client.js";
import { AppError } from "../middleware/errorHandler.js";
import { queueAnalytics } from "./analyticsService.js";
import { kickChainWorker } from "./chainWorker.js";
import { assertCompliant } from "./compliance.js";
import { lockLedger } from "./playRecord.js";
import { depositLimitBlock, depositsToday, exclusionBlock, loadRgState, rgError } from "./responsibleGaming.js";

// Simulated purchases. There is no payment provider: picking a pack credits coins.
//
// Packs sell at par, exactly like cash-out pays (100 coins = 1.00 DEMO). A bonus
// pack could be bought and cashed out straight away at a profit.
export const COINS_PER_CREDIT = 100;
export const PACKS = [500, 1000, 2500, 5000].map((coins) => ({
  id: `coins-${coins}`,
  coins,
  demoPrice: (coins / COINS_PER_CREDIT).toFixed(2),
}));

export interface PurchaseResult {
  coinsGranted: number;
  coinBalance: number;
  replayed: boolean;
}

export async function simulatePurchase(userId: string, packId: string, idempotencyKey: string): Promise<PurchaseResult> {
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) throw new AppError(400, "Unknown coin pack", { code: "UNKNOWN_PACK" });

  // One transaction on the locked User row: replay check, limit check, purchase
  // row, credit and ledger entry. Parallel purchases cannot jointly pass the
  // deposit limit, and one idempotency key can credit only once.
  let result: PurchaseResult;
  try {
    result = await prisma.$transaction(async (tx) => {
      const now = await lockLedger(tx, userId);

      const prior = await tx.simulatedPurchase.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } } });
      if (prior) {
        if (prior.packId !== pack.id) {
          throw new AppError(409, "idempotencyKey was already used for a different pack", { code: "IDEMPOTENCY_KEY_REUSED" });
        }
        const u = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { coinBalance: true } });
        return { coinsGranted: prior.coinsGranted, coinBalance: u.coinBalance, replayed: true };
      }

      await assertCompliant(tx, userId, "play");
      const rg = await loadRgState(userId, now, tx);
      const excluded = exclusionBlock(rg, now);
      if (excluded) throw rgError(excluded);
      const deposited = await depositsToday(tx, userId, now);
      const block = depositLimitBlock(rg.dailyDepositLimitCoins, deposited, pack.coins, now);
      if (block) {
        const limit = rg.dailyDepositLimitCoins!;
        throw rgError(
          block,
          `This simulated purchase was not credited: it would take you over your daily deposit limit (${deposited} of ${limit} coins used today).`,
          { depositedTodayCoins: deposited, dailyDepositLimitCoins: limit, attemptedCoins: pack.coins },
        );
      }

      const purchase = await tx.simulatedPurchase.create({
        data: {
          userId,
          packId: pack.id,
          idempotencyKey,
          coinsGranted: pack.coins,
          // Unique per purchase and says nothing about the user.
          receiptHash: keccak256(toUtf8Bytes(`aurum-demo-purchase:${userId}:${idempotencyKey}`)),
          createdAt: now,
        },
      });
      const u = await tx.user.update({
        where: { id: userId },
        data: { coinBalance: { increment: pack.coins } },
        select: { coinBalance: true },
      });
      await tx.transaction.create({
        data: { userId, type: "SIMULATED_PURCHASE", coinDelta: pack.coins, balanceAfter: u.coinBalance, purchaseId: purchase.id, createdAt: now },
      });
      return { coinsGranted: pack.coins, coinBalance: u.coinBalance, replayed: false };
    });
  } catch (err) {
    // Written outside the rolled-back transaction so the refusal is on record.
    if (err instanceof AppError && err.extra?.code === "RG_DEPOSIT_LIMIT") {
      await prisma.rgEvent.create({ data: { userId, type: "DEPOSIT_BLOCKED", payload: err.extra as object } });
    }
    throw err;
  }

  if (!result.replayed) {
    queueAnalytics(userId, { type: "purchase", coinsAdded: result.coinsGranted });
    kickChainWorker(); // on-chain audit entry; the purchase row is the durable job
  }
  return result;
}
