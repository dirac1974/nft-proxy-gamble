// Card display helpers (card integer 0-51 → rank + suit; 52 and 53 are jokers)
const RANK_LABELS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUIT_LABELS = ["♣", "♦", "♥", "♠"] as const;
const SUIT_NAMES = ["clubs", "diamonds", "hearts", "spades"] as const;

export interface CardInfo {
  rank: string;
  suit: string;
  suitName: "clubs" | "diamonds" | "hearts" | "spades";
  isRed: boolean;
  label: string;
}

const RANK_NAMES = [...RANK_LABELS.slice(0, 9), "Jack", "Queen", "King", "Ace"];
/** For screen readers. */
export const spokenCard = (card: number): string => (card >= 52 ? "Joker" : `${RANK_NAMES[card % 13]} of ${SUIT_NAMES[Math.floor(card / 13)]}`);

export function decodeCard(card: number): CardInfo {
  if (card >= 52) return { rank: "Joker", suit: "", suitName: card === 52 ? "hearts" : "spades", isRed: card === 52, label: "Joker" };
  const rank = RANK_LABELS[card % 13]!;
  const suitIdx = Math.floor(card / 13);
  const suit = SUIT_LABELS[suitIdx]!;
  const suitName = SUIT_NAMES[suitIdx]!;
  const isRed = suitIdx === 1 || suitIdx === 2;
  return { rank, suit, suitName, isRed, label: `${rank}${suit}` };
}
