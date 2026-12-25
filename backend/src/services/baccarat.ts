import { createHmac } from "crypto";

// Punto banco baccarat, 8 decks, a fresh shoe every round. No commission: a
// winning banker bet pays 1:1, except that a banker win with a three-card total
// of 7 is a push. Every payout is therefore a whole number of coins.
//
// Card encoding matches the other card games: 0–51, rank = card % 13
// (0=2 … 8=10, 9=J, 10=Q, 11=K, 12=A), suit = floor(card / 13).
//
// Provably fair: the shoe is 416 cards in fixed order. Card i of the round is
// taken from the cards still in the shoe by
//   HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}:baccarat:${i}`) mod (416 - i)
// (a partial Fisher-Yates shuffle), so the revealed seed reproduces every card.
//
// Return to player (exact, demo/math/RESULTS.md): player 98.765%, banker
// 98.982%, tie 85.640%, either pair 89.639%.

export const BACCARAT_GAME_TYPE = "baccarat-8deck-nc-1-0";
export const BACCARAT_MAX_TOTAL = 1000; // coins per round
const SHOE = 416;

export const BACCARAT_BETS = ["player", "banker", "tie", "playerPair", "bankerPair"] as const;
export type BaccaratBetType = (typeof BACCARAT_BETS)[number];
export interface BaccaratBet {
  type: BaccaratBetType;
  amount: number;
}

/** Profit to stake, "X:1". */
export const BACCARAT_PAYS: Record<BaccaratBetType, number> = { player: 1, banker: 1, tie: 8, playerPair: 11, bankerPair: 11 };

export function drawCards(serverSeed: string, clientSeed: string, nonce: number, count: number): number[] {
  const shoe = Array.from({ length: SHOE }, (_, i) => i % 52);
  return Array.from({ length: count }, (_, i) => {
    const digest = createHmac("sha256", serverSeed).update(`${clientSeed}:${nonce}:baccarat:${i}`).digest("hex");
    const j = i + Number(BigInt("0x" + digest) % BigInt(SHOE - i));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
    return shoe[i];
  });
}

/** Ace 1, 2–9 face value, tens and pictures 0. */
export function cardPoints(card: number): number {
  const rank = card % 13;
  return rank === 12 ? 1 : rank <= 7 ? rank + 2 : 0;
}
export const handTotal = (cards: readonly number[]): number => cards.reduce((a, c) => a + cardPoints(c), 0) % 10;

/** The fixed third-card table for the banker once the player has drawn. */
export function bankerDraws(banker: number, playerThird: number): boolean {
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

/** Play the hand out from the top of the shoe: player, banker, player, banker, then any third cards. */
export function playHand(cards: readonly number[]): BaccaratHand {
  const player = [cards[0], cards[2]];
  const banker = [cards[1], cards[3]];
  let next = 4;
  const natural = handTotal(player) >= 8 || handTotal(banker) >= 8;
  if (!natural) {
    if (handTotal(player) <= 5) {
      const third = cards[next++];
      player.push(third);
      if (bankerDraws(handTotal(banker), cardPoints(third))) banker.push(cards[next++]);
    } else if (handTotal(banker) <= 5) {
      banker.push(cards[next++]);
    }
  }
  const playerTotal = handTotal(player);
  const bankerTotal = handTotal(banker);
  return { player, banker, playerTotal, bankerTotal, winner: playerTotal > bankerTotal ? "player" : bankerTotal > playerTotal ? "banker" : "tie" };
}

/** Total returned for one bet, stake included. */
export function betReturn(bet: BaccaratBet, h: BaccaratHand): number {
  const win = bet.amount * (BACCARAT_PAYS[bet.type] + 1);
  const pair = (c: readonly number[]) => c[0] % 13 === c[1] % 13;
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
