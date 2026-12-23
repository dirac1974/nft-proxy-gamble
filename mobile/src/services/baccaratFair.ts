import { hashServerSeed, hmacMod } from "./provablyFair";

// Mirrors backend/src/services/baccarat.ts exactly. The app replays every hand
// from the revealed seed and works out the payout itself.

const SHOE = 416;
export const BACCARAT_BETS = ["player", "banker", "tie", "playerPair", "bankerPair"] as const;
export type BaccaratBetType = (typeof BACCARAT_BETS)[number];
export type BaccaratStakes = Partial<Record<BaccaratBetType, number>>;
export interface BaccaratBet {
  type: BaccaratBetType;
  amount: number;
}
export const BACCARAT_PAYS: Record<BaccaratBetType, number> = { player: 1, banker: 1, tie: 8, playerPair: 11, bankerPair: 11 };
export const BACCARAT_MAX_TOTAL = 1000;

export function drawBaccaratCards(serverSeed: string, clientSeed: string, nonce: number, count = 6): number[] {
  const shoe = Array.from({ length: SHOE }, (_, i) => i % 52);
  return Array.from({ length: count }, (_, i) => {
    const j = i + hmacMod(serverSeed, `${clientSeed}:${nonce}:baccarat:${i}`, SHOE - i);
    const card = shoe[j]!;
    shoe[j] = shoe[i]!;
    shoe[i] = card;
    return card;
  });
}

export function cardPoints(card: number): number {
  const rank = card % 13;
  return rank === 12 ? 1 : rank <= 7 ? rank + 2 : 0;
}
export const handTotal = (cards: readonly number[]): number => cards.reduce((a, c) => a + cardPoints(c), 0) % 10;

function bankerDraws(banker: number, playerThird: number): boolean {
  if (banker <= 2) return true;
  if (banker === 3) return playerThird !== 8;
  if (banker === 4) return playerThird >= 2 && playerThird <= 7;
  if (banker === 5) return playerThird >= 4 && playerThird <= 7;
  return banker === 6 && (playerThird === 6 || playerThird === 7);
}

export type BaccaratWinner = "player" | "banker" | "tie";
export interface BaccaratHand {
  player: number[];
  banker: number[];
  playerTotal: number;
  bankerTotal: number;
  winner: BaccaratWinner;
}

export function playBaccaratHand(cards: readonly number[]): BaccaratHand {
  const player = [cards[0]!, cards[2]!];
  const banker = [cards[1]!, cards[3]!];
  let next = 4;
  if (handTotal(player) < 8 && handTotal(banker) < 8) {
    if (handTotal(player) <= 5) {
      const third = cards[next++]!;
      player.push(third);
      if (bankerDraws(handTotal(banker), cardPoints(third))) banker.push(cards[next++]!);
    } else if (handTotal(banker) <= 5) {
      banker.push(cards[next++]!);
    }
  }
  const playerTotal = handTotal(player);
  const bankerTotal = handTotal(banker);
  return { player, banker, playerTotal, bankerTotal, winner: playerTotal > bankerTotal ? "player" : bankerTotal > playerTotal ? "banker" : "tie" };
}

export function baccaratReturn(bet: BaccaratBet, h: BaccaratHand): number {
  const win = bet.amount * (BACCARAT_PAYS[bet.type] + 1);
  const pair = (c: readonly number[]) => c[0]! % 13 === c[1]! % 13;
  switch (bet.type) {
    case "playerPair":
      return pair(h.player) ? win : 0;
    case "bankerPair":
      return pair(h.banker) ? win : 0;
    case "tie":
      return h.winner === "tie" ? win : 0;
    case "player":
      return h.winner === "tie" ? bet.amount : h.winner === "player" ? win : 0;
    case "banker":
      if (h.winner !== "banker") return h.winner === "tie" ? bet.amount : 0;
      return h.banker.length === 3 && h.bankerTotal === 7 ? bet.amount : win;
  }
}

export interface RoundCheck {
  seedHashMatches: boolean;
  outcomeMatches: boolean;
  payoutMatches: boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Payouts recomputed here against what the server says it credited. */
export const paysMatch = (pays: readonly number[], claim: { totalReturn: number; results: readonly { payout: number }[] }): boolean =>
  claim.results.length === pays.length &&
  pays.every((p, i) => claim.results[i]!.payout === p) &&
  claim.totalReturn === pays.reduce((a, p) => a + p, 0);

export function verifyBaccarat(
  r: BaccaratHand & { serverSeed: string; serverSeedHash: string; clientSeed: string; nonce: number; totalReturn: number; results: readonly { payout: number }[] },
  bets: readonly BaccaratBet[],
): RoundCheck {
  const hand = playBaccaratHand(drawBaccaratCards(r.serverSeed, r.clientSeed, r.nonce));
  return {
    seedHashMatches: hashServerSeed(r.serverSeed) === r.serverSeedHash,
    outcomeMatches: same([hand.player, hand.banker, hand.playerTotal, hand.bankerTotal, hand.winner], [r.player, r.banker, r.playerTotal, r.bankerTotal, r.winner]),
    payoutMatches: paysMatch(bets.map((b) => baccaratReturn(b, hand)), r),
  };
}
