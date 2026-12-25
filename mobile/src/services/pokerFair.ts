import { keccak256, toBytes } from "viem";
import { generateDeck, hashServerSeed } from "./provablyFair";
import type { RoundCheck } from "./baccaratFair";
import { dealTimes, drawRound, playId, rulesFor, type Pick, type Play } from "./videoPoker/engine";

// The whole hand worked out again on this device: the cards dealt, every hand drawn, the multipliers and the pays.

/** Matches backend/src/services/videoPoker.ts:picker. */
export const picker = (serverSeed: string, clientSeed: string): Pick => (label, n) =>
  Number(BigInt(keccak256(toBytes(`${serverSeed}:${clientSeed}:0:${label}`))) % BigInt(n));

export interface PokerLine { cards: number[]; rank: string; times: number; win: number; next: number }
export interface PokerHand {
  sessionId: string;
  bet: Play;
  stake: number;
  serverSeedHash: string;
  clientSeed: string;
  dealtCards: number[];
  /** One multiplier per hand. */
  times: number[];
}
export interface PokerResult {
  serverSeed: string;
  holds: boolean[];
  lines: PokerLine[];
  /** Reel Poker: the window, top row first. */
  window: number[][] | null;
  payout: number;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** `gameType` is the bet as the server recorded it. Carry X multipliers come from the hand before, so they are taken as shown. */
export function verifyPoker(hand: PokerHand & { gameType?: string }, r: PokerResult): RoundCheck {
  const seedHashMatches = hashServerSeed(r.serverSeed) === hand.serverSeedHash;
  const rules = rulesFor(hand.bet);
  if (!rules) return { seedHashMatches, outcomeMatches: false, payoutMatches: false };
  const pick = picker(r.serverSeed, hand.clientSeed);
  const deck = generateDeck(r.serverSeed, hand.clientSeed, 0, rules.game.deck);
  const times = rules.mode.id === "carry" ? hand.times : Array<number>(rules.lines).fill(rules.mode.id === "times" ? dealTimes(pick) : 1);
  const round = drawRound(rules, deck, r.holds, times, pick);
  return {
    seedHashMatches,
    outcomeMatches:
      (hand.gameType === undefined || hand.gameType === playId(hand.bet)) &&
      same(hand.dealtCards, deck.slice(0, 5)) && same(hand.times, times) && same(r.window, round.window) &&
      same(r.lines.map((l) => [l.cards, l.rank, l.next]), round.lines.map((l) => [l.cards, rules.game.rows[l.row]?.code ?? "LOSE", l.next])),
    payoutMatches: hand.stake === rules.stake && r.payout === round.total && same(r.lines.map((l) => [l.times, l.win]), round.lines.map((l) => [l.times, l.win])),
  };
}
