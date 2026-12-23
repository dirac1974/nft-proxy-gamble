import { PAYOUT_RATIOS, coverage, type PlacedBet } from "@/components/roulette/rouletteModel";
import { countCatches, payFor } from "@/components/keno/kenoModel";
import { PAYTABLES, normalizeRank, rowPayout } from "@/components/videopoker/pokerData";
import { evaluateHand } from "@/components/videopoker/handEval";
import type { PokerVariant } from "./api";

// Recomputes what each game should have paid, from the verified outcome, to
// compare with what the server says it credited.

export function roulettePaysMatch(
  winningNumber: number,
  bets: readonly PlacedBet[],
  claim: { totalReturn: number; results: readonly { payout: number }[] },
): boolean {
  const pays = bets.map((b) => (coverage(b).includes(winningNumber) ? b.amount * (PAYOUT_RATIOS[b.type] + 1) : 0));
  return (
    claim.results.length === pays.length &&
    pays.every((p, i) => claim.results[i]!.payout === p) &&
    claim.totalReturn === pays.reduce((a, p) => a + p, 0)
  );
}

export function kenoPaysMatch(
  drawn: readonly number[],
  cards: readonly { spots: readonly number[]; bet: number }[],
  claim: { totalReturn: number; results: readonly { payout: number }[] },
): boolean {
  const pays = cards.map((c) => payFor(c.spots.length, countCatches(c.spots, drawn), c.bet));
  return (
    claim.results.length === pays.length &&
    pays.every((p, i) => claim.results[i]!.payout === p) &&
    claim.totalReturn === pays.reduce((a, p) => a + p, 0)
  );
}

export function pokerPaysMatch(finalCards: number[], variant: PokerVariant, bet: number, claim: { payout: number; rank: string }): boolean {
  const rank = normalizeRank(evaluateHand(finalCards, variant));
  const row = PAYTABLES[variant].find((r) => r.code === rank);
  return claim.payout === (row ? rowPayout(row, bet) : 0) && normalizeRank(claim.rank) === rank;
}
