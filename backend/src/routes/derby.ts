import { z } from "zod";
import { AppError } from "../middleware/errorHandler.js";
import {
  DERBY_BETS,
  DERBY_GAME_TYPE,
  DERBY_MAX_BETS,
  DERBY_MAX_TOTAL,
  DerbyBetError,
  checkBet,
  derbyBetReturn,
  raceCard,
  raceFinish,
  type DerbyBet,
} from "../services/derby.js";
import { oneShotGame } from "./oneShotGame.js";

const bets = z
  .array(z.object({ type: z.enum(DERBY_BETS), horses: z.array(z.number().int()).min(1).max(2), amount: z.number().int().min(1).max(DERBY_MAX_TOTAL) }))
  .min(1)
  .max(DERBY_MAX_BETS);

export default oneShotGame<DerbyBet>({
  gameType: DERBY_GAME_TYPE,
  label: "horse racing",
  bets,
  maxTotal: DERBY_MAX_TOTAL,
  preview: ({ serverSeedHash, clientSeed }, nonce) => ({ weights: raceCard(serverSeedHash, clientSeed, nonce) }),
  resolve({ serverSeed, serverSeedHash, clientSeed }, nonce, placed) {
    try {
      placed.forEach(checkBet);
    } catch (e) {
      if (e instanceof DerbyBetError) throw new AppError(400, e.message);
      throw e;
    }
    const weights = raceCard(serverSeedHash, clientSeed, nonce);
    const finish = raceFinish(serverSeed, clientSeed, nonce, weights);
    const results = placed.map((b) => ({ ...b, payout: derbyBetReturn(b, weights, finish) }));
    return {
      totalWagered: placed.reduce((a, b) => a + b.amount, 0),
      totalReturn: results.reduce((a, r) => a + r.payout, 0),
      outcome: { weights, finish, results },
    };
  },
});
