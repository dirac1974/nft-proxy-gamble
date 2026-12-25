// Video poker rules, shared by the server and the app: mobile/src/services/videoPoker/engine.ts is the same file (a test
// compares them; `npm run poker -- sync` in demo/ copies it). Pure: no imports except the pay tables, no randomness.
import { GAMES, type PokerGame, type PokerTable } from "./catalogue.js";

// Cards: 0-51 as rank + 13 * suit (rank 0 = 2 ... 12 = ace; clubs, diamonds, hearts, spades). 52 and 53 are jokers.
export const JOKER = 52;
export const MAX_COINS = 5;
/** What a natural royal pays per coin below five coins, on every table that pays more at five. */
export const SHORT_ROYAL = 250;
export const COIN_VALUES = [1, 5, 10, 25, 100] as const;
export const MAX_STAKE = 1000;

export type ModeId = "hands" | "reel" | "times" | "carry";
export interface Mode {
  id: ModeId;
  name: string;
  /** Line counts on offer. */
  lines: readonly number[];
  /** Coins per line paid for the feature, on top of the five that count for wins. 0: any 1 to 5 coins can be bet. */
  extra: number;
  blurb: string;
}
export const MODES: readonly Mode[] = [
  { id: "hands", name: "Hands", lines: [1, 3, 5, 10, 25, 50, 100], extra: 0, blurb: "Hold once. Every hand keeps your cards and draws from its own deck." },
  { id: "reel", name: "Reel Poker", lines: [9, 20], extra: 0, blurb: "Held cards fill their whole reel. The other reels spin, and wins count on lines." },
  { id: "times", name: "Lucky Times", lines: [1, 3, 5, 10], extra: 1, blurb: "A sixth coin per hand. About 1 deal in 15 brings a multiplier from 2x to 10x for every hand." },
  { id: "carry", name: "Carry X", lines: [3, 5, 10], extra: 5, blurb: "Bet double. Every winning hand leaves a multiplier, up to 12x, for the next hand in its place." },
];
export const modeOf = (id: string): Mode | undefined => MODES.find((m) => m.id === id);
export const gameOf = (id: string): PokerGame | undefined => GAMES.find((g) => g.id === id);
export const tableOf = (game: PokerGame, id: string): PokerTable | undefined => game.tables.find((t) => t.id === id);

/** Lucky Times: 1 deal in 15 has a multiplier. The weights are out of 100 and average 4.05. */
export const TIMES_ONE_IN = 15;
export const TIMES: readonly { times: number; weight: number }[] = [
  { times: 2, weight: 17 }, { times: 3, weight: 33 }, { times: 4, weight: 16 }, { times: 5, weight: 24 }, { times: 8, weight: 6 }, { times: 10, weight: 4 },
];

// Rows of the three-row window, one per reel, for each line: 0 top, 1 middle, 2 bottom. The first nine are the nine line game.
export const REEL_LINES: readonly (readonly number[])[] = [
  [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2], [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1],
  [1, 0, 1, 2, 1], [1, 2, 1, 0, 1], [0, 1, 1, 1, 0], [2, 1, 1, 1, 2], [0, 1, 0, 1, 0], [2, 1, 2, 1, 2], [1, 1, 0, 1, 1], [1, 1, 2, 1, 1], [0, 0, 2, 0, 0], [2, 2, 0, 2, 2], [0, 2, 2, 2, 0],
];

// ---- What a hand is ---------------------------------------------------------------------------------------------------

export type Category = "FIVE_WILDS" | "FOUR_DEUCES" | "ROYAL" | "WILD_ROYAL" | "FIVE" | "STRAIGHT_FLUSH" | "FOUR" | "FULL_HOUSE" | "FLUSH" | "STRAIGHT" | "THREE" | "TWO_PAIR" | "PAIR" | "NOTHING";
export interface Made {
  cat: Category;
  /** Rank of the five, four or pair; -1 when the category has none. */
  rank: number;
  /** Rank of the card beside four of a kind or four deuces; -1 for a joker or none. */
  kicker: number;
}

const popcount = (m: number): number => { let n = 0; for (; m; m &= m - 1) n++; return n; };
/** Do these ranks, all different, fit in one straight with wilds in the gaps? The ace also counts as low. */
const RUNS: number[] = [0b1000000001111, ...Array.from({ length: 9 }, (_, i) => 0b11111 << i)];
const inRun = (mask: number): boolean => RUNS.some((r) => (mask & ~r) === 0);
const HIGH = 0b1111100000000; // ten to ace

export function classify(cards: readonly number[], deucesWild: boolean): Made {
  if (cards.length !== 5) throw new Error("A hand has five cards");
  const count = new Array<number>(13).fill(0);
  let wilds = 0, deuces = 0, mask = 0, suit = -1, suited = true, most = 0, top = -1;
  for (const c of cards) {
    const r = c % 13;
    if (c >= JOKER) { wilds++; continue; }
    if (deucesWild && r === 0) { wilds++; deuces++; continue; }
    const s = (c / 13) | 0;
    if (suit >= 0 && s !== suit) suited = false;
    suit = s;
    mask |= 1 << r;
    const n = ++count[r]!;
    if (n > most || (n === most && r > top)) { most = n; top = r; }
  }
  if (wilds === 5) return { cat: "FIVE_WILDS", rank: -1, kicker: -1 };
  if (deuces === 4) return { cat: "FOUR_DEUCES", rank: 0, kicker: top };
  const distinct = popcount(mask);
  const straight = distinct === 5 - wilds && inRun(mask);
  const alike = most + wilds;
  if (suited && straight && (mask & ~HIGH) === 0) return { cat: wilds ? "WILD_ROYAL" : "ROYAL", rank: -1, kicker: -1 };
  if (alike === 5) return { cat: "FIVE", rank: top, kicker: -1 };
  if (suited && straight) return { cat: "STRAIGHT_FLUSH", rank: -1, kicker: -1 };
  // The highest rank wins a tie for the four: with three wilds, either of two cards can be made four.
  if (alike === 4) return { cat: "FOUR", rank: top, kicker: wilds ? -1 : count.indexOf(1) };
  if (distinct === 2) return { cat: "FULL_HOUSE", rank: -1, kicker: -1 };
  if (suited) return { cat: "FLUSH", rank: -1, kicker: -1 };
  if (straight) return { cat: "STRAIGHT", rank: -1, kicker: -1 };
  if (alike === 3) return { cat: "THREE", rank: top, kicker: -1 };
  if (distinct === 3) return { cat: "TWO_PAIR", rank: top, kicker: -1 };
  if (alike === 2) return { cat: "PAIR", rank: top, kicker: -1 };
  return { cat: "NOTHING", rank: -1, kicker: -1 };
}

/** The pay row this hand belongs to, as an index into game.rows; -1 for no win. */
export function rowFor(game: PokerGame, made: Made): number {
  return game.rows.findIndex(
    (r) => r.cat === made.cat && (!r.ranks || r.ranks.includes(made.rank)) && (!r.kickers || r.kickers.includes(made.kicker)),
  );
}
export const evaluate = (game: PokerGame, cards: readonly number[]): number => rowFor(game, classify(cards, game.deuces));

/** Pay per coin for a row. Below five coins the natural royal pays less. */
export function payPerCoin(game: PokerGame, table: PokerTable, row: number, coins: number): number {
  if (row < 0) return 0;
  const pay = table.pays[row]!;
  return game.rows[row]!.cat === "ROYAL" && coins < MAX_COINS ? Math.min(pay, SHORT_ROYAL) : pay;
}

// ---- A bet ------------------------------------------------------------------------------------------------------------

export interface Play { game: string; table: string; mode: ModeId; lines: number; coins: number; coinValue: number }
export interface Rules { game: PokerGame; table: PokerTable; mode: Mode; lines: number; coins: number; coinValue: number; /** Coins debited for the round. */ stake: number }

/** Null unless this is a bet the game offers. */
export function rulesFor(p: Play): Rules | null {
  const game = gameOf(p.game), mode = modeOf(p.mode);
  const table = game && tableOf(game, p.table);
  if (!game || !table || !mode || !mode.lines.includes(p.lines)) return null;
  if (!Number.isInteger(p.coins) || p.coins < 1 || p.coins > MAX_COINS || (mode.extra > 0 && p.coins !== MAX_COINS)) return null;
  if (mode.id === "carry" && !game.carry) return null;
  if (!(COIN_VALUES as readonly number[]).includes(p.coinValue)) return null;
  const stake = (p.coins + mode.extra) * p.lines * p.coinValue;
  return stake > MAX_STAKE ? null : { game, table, mode, lines: p.lines, coins: p.coins, coinValue: p.coinValue, stake };
}

/** The bet as one string, kept with the round: a hand always finishes by the rules it was dealt under. */
export const playId = (p: Play): string => ["vp", p.game, p.table, p.mode + p.lines, `c${p.coins}`, `v${p.coinValue}`].join(":");
export function readPlayId(id: string): Play | null {
  const m = /^vp:([a-z0-9-]+):([a-z0-9-]+):([a-z]+)(\d+):c(\d+):v(\d+)$/.exec(id);
  return m ? { game: m[1]!, table: m[2]!, mode: m[3] as ModeId, lines: Number(m[4]), coins: Number(m[5]), coinValue: Number(m[6]) } : null;
}

// ---- A round ----------------------------------------------------------------------------------------------------------

/** A number from 0 to n - 1, fixed by the seeds and the label. */
export type Pick = (label: string, n: number) => number;

/** The multiplier of a Lucky Times deal; 1 for none. */
export function dealTimes(pick: Pick): number {
  if (pick("times", TIMES_ONE_IN) !== 0) return 1;
  let at = pick("times:size", 100);
  for (const t of TIMES) { if (at < t.weight) return t.times; at -= t.weight; }
  throw new Error("Multiplier weights do not add up to 100");
}

export interface Line {
  cards: number[];
  /** Index into game.rows; -1 for no win. */
  row: number;
  times: number;
  /** Coins paid, multiplier included. */
  win: number;
  /** Carry X: the multiplier left for the next hand in this place. */
  next: number;
}
export interface PokerRound { lines: Line[]; /** Reel Poker: the window, top row first. */ window: number[][] | null; total: number }

/** How many cards of the shuffled deck a round can use up. */
export const DECK_USED = 20;

/** `deck` is the shuffled deck: the first five were dealt. `times` has one multiplier per line. */
export function drawRound(rules: Rules, deck: readonly number[], holds: readonly boolean[], times: readonly number[], pick: Pick): PokerRound {
  const { game, table, mode, coins, coinValue } = rules;
  if (holds.length !== 5 || times.length !== rules.lines) throw new Error("Wrong number of holds or multipliers");
  const dealt = deck.slice(0, 5);
  const open = holds.flatMap((h, i) => (h ? [] : [i]));
  const hands: number[][] = [];
  let window: number[][] | null = null;
  const filled = (draw: (nth: number) => number): number[] => { let k = 0; return dealt.map((c, i) => (holds[i] ? c : draw(k++))); };

  if (mode.id === "reel") {
    // All open cells are dealt from the same 47 cards: the middle row first, then the top, then the bottom.
    const row = (n: number) => filled((k) => deck[5 + n * open.length + k]!);
    const [middle, top, bottom] = [row(0), row(1), row(2)];
    window = [top!, middle!, bottom!];
    for (const line of REEL_LINES.slice(0, rules.lines)) hands.push(line.map((r, reel) => window![r]![reel]!));
  } else {
    hands.push(filled((k) => deck[5 + k]!));
    // Every other hand draws from its own copy of the cards that were not dealt.
    for (let n = 1; n < rules.lines; n++) {
      const rest = game.deck - 5, moved = new Map<number, number>();
      hands.push(filled((k) => {
        const at = k + pick(`hand${n}:${k}`, rest - k);
        const card = moved.get(at) ?? at;
        moved.set(at, moved.get(k) ?? k);
        return restOf(deck, card);
      }));
    }
  }

  const lines = hands.map((cards, i): Line => {
    const row = evaluate(game, cards);
    return { cards, row, times: times[i]!, win: payPerCoin(game, table, row, coins) * coins * coinValue * times[i]!, next: mode.id === "carry" ? carryFor(game, row, rules.lines) : 1 };
  });
  return { lines, window, total: lines.reduce((a, l) => a + l.win, 0) };
}
/** Undealt card number `at`, in the order of the shuffled deck. */
function restOf(deck: readonly number[], at: number): number {
  const card = deck[5 + at];
  if (card === undefined) throw new Error("The whole deck is needed to draw several hands");
  return card;
}

/** Carry X: what a hand leaves behind, by pay row and number of lines. A losing hand leaves 1. */
export function carryFor(game: PokerGame, row: number, lines: number): number {
  if (row < 0 || !game.carry) return 1;
  const m = game.carry[row]!;
  return typeof m === "number" ? m : m[lines === 3 ? 0 : lines === 5 ? 1 : 2]!;
}

/** Positions of the cards that make the win, to light them up. */
export function winningCards(game: PokerGame, cards: readonly number[]): number[] {
  const made = classify(cards, game.deuces);
  if (rowFor(game, made) < 0) return [];
  const wild = (c: number) => c >= JOKER || (game.deuces && c % 13 === 0);
  const at = (keep: (c: number) => boolean) => cards.flatMap((c, i) => (keep(c) ? [i] : []));
  if (made.cat === "FOUR_DEUCES") return at((c) => c < JOKER && c % 13 === 0);
  if (made.cat === "FOUR" || made.cat === "THREE" || made.cat === "PAIR") {
    let need = made.cat === "FOUR" ? 4 : made.cat === "THREE" ? 3 : 2;
    need -= cards.filter(wild).length;
    return at((c) => wild(c) || (c % 13 === made.rank && need-- > 0));
  }
  if (made.cat === "TWO_PAIR") return at((c) => cards.filter((x) => x % 13 === c % 13).length === 2);
  return [0, 1, 2, 3, 4];
}
