import type { Request, Response, NextFunction } from "express";
import { prisma } from "../db/client.js";
import { assertCompliant } from "../services/compliance.js";
import { exclusionBlock, loadRgState, rgError, wagerBlockFor } from "../services/responsibleGaming.js";

// Gate for every route that starts a round or places its opening stake
// (start-session, deal, spin, play). Two checks, in this order:
//   1. simulated licence checks: 451 REGION_NOT_LICENSED or 403 COMPLIANCE_REQUIRED
//   2. responsible gaming: 403 RG_COOL_OFF | RG_SELF_EXCLUDED | RG_LOSS_LIMIT
//
// Deliberately NOT applied to routes that finish a round already staked
// (/game/draw, /blackjack/action hit|stand, declining insurance, /slots/feature):
// blocking them would trap the player's stake in an unfinished round. Actions
// that ADD stake to a running round call assertCanAddStake instead.
export async function requireCanWager(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.userId;
    await assertCompliant(prisma, userId, "play");
    const block = await wagerBlockFor(userId, new Date());
    next(block ? rgError(block) : undefined);
  } catch (err) {
    next(err);
  }
}

// Double, split and insurance put more coins at risk mid-round, so the licence
// checks and any break or self-exclusion apply. The player can always hit, stand
// or decline instead. The daily loss limit is not checked here: the running
// stake already counts as a loss until the round settles, so it would refuse a
// double on a hand that may still win.
export async function assertCanAddStake(userId: string): Promise<void> {
  await assertCompliant(prisma, userId, "play");
  const now = new Date();
  const block = exclusionBlock(await loadRgState(userId, now), now);
  if (block) throw rgError(block);
}
