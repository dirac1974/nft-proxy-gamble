import { z } from "zod";
import { BACCARAT_BETS, BACCARAT_GAME_TYPE, BACCARAT_MAX_TOTAL, betReturn, drawCards, playHand, type BaccaratBet } from "../services/baccarat.js";
import { oneShotGame } from "./oneShotGame.js";

const bets = z
  .array(z.object({ type: z.enum(BACCARAT_BETS), amount: z.number().int().min(1).max(BACCARAT_MAX_TOTAL) }))
  .min(1)
  .max(BACCARAT_BETS.length)
  .refine((b) => new Set(b.map((x) => x.type)).size === b.length, "Each bet may be placed once");

export default oneShotGame<BaccaratBet>({
  gameType: BACCARAT_GAME_TYPE,
  label: "baccarat",
  bets,
  maxTotal: BACCARAT_MAX_TOTAL,
  resolve({ serverSeed, clientSeed }, nonce, placed) {
    const hand = playHand(drawCards(serverSeed, clientSeed, nonce, 6));
    const results = placed.map((b) => ({ ...b, payout: betReturn(b, hand) }));
    return {
      totalWagered: placed.reduce((a, b) => a + b.amount, 0),
      totalReturn: results.reduce((a, r) => a + r.payout, 0),
      outcome: { ...hand, results },
    };
  },
});
