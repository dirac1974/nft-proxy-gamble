import { PAYOUT_RATIOS, coverage, type PlacedBet } from "@/components/roulette/rouletteModel";
import { countCatches, payFor } from "@/components/keno/kenoModel";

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
