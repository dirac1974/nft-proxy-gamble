// Every video poker game and the pay tables an operator can choose from. The same file is in mobile/src/services/videoPoker/.
// Pays are for one coin; the natural royal is the five-coin pay. `published` is the return with perfect play as listed on
// wizardofodds.com (checked 2026-12-24); the tests recompute every one of them from the pays.
import type { Category } from "./engine.js";

export interface PayRow { code: string; label: string; cat: Category; ranks?: readonly number[]; kickers?: readonly number[]; help: string }
export interface PokerTable { id: string; pays: readonly number[]; published: number }
export interface PokerGame {
  id: string;
  name: string;
  blurb: string;
  /** 52 cards, 53 with a joker, 54 with two. */
  deck: 52 | 53 | 54;
  deuces: boolean;
  /** Best first. A hand gets the first row it fits. */
  rows: readonly PayRow[];
  /** Most generous first. */
  tables: readonly PokerTable[];
  /** The table in use until an operator picks another. */
  start: string;
  /** Carry X multipliers per row: one number, or one each for 3, 5 and 10 hands. Null where the game is not offered. */
  carry: readonly (number | readonly number[])[] | null;
}

const ROWS = {
  ROYAL_FLUSH: { label: "Royal flush", cat: "ROYAL", help: "Ten to ace, same suit" },
  NATURAL_ROYAL: { label: "Natural royal", cat: "ROYAL", help: "Ten to ace, same suit, no wilds" },
  WILD_ROYAL: { label: "Wild royal", cat: "WILD_ROYAL", help: "Royal flush with a wild card" },
  FIVE_WILDS: { label: "Five wilds", cat: "FIVE_WILDS", help: "All four deuces and the joker" },
  FOUR_DEUCES: { label: "Four deuces", cat: "FOUR_DEUCES", help: "All four 2s" },
  FOUR_DEUCES_ACE: { label: "Four deuces + ace", cat: "FOUR_DEUCES", kickers: [12], help: "All four 2s and an ace" },
  FIVE_OF_A_KIND: { label: "Five of a kind", cat: "FIVE", help: "Five of one rank with wilds" },
  FIVE_ACES: { label: "Five aces", cat: "FIVE", ranks: [12], help: "Aces and wilds" },
  FIVE_3_4_5: { label: "Five 3s, 4s, 5s", cat: "FIVE", ranks: [1, 2, 3], help: "Five 3s, 4s or 5s with wilds" },
  FIVE_6_K: { label: "Five 6s to kings", cat: "FIVE", ranks: [4, 5, 6, 7, 8, 9, 10, 11], help: "Five of any rank from 6 to king with wilds" },
  STRAIGHT_FLUSH: { label: "Straight flush", cat: "STRAIGHT_FLUSH", help: "Five in a row, same suit" },
  FOUR_OF_A_KIND: { label: "Four of a kind", cat: "FOUR", help: "Four of one rank" },
  FOUR_ACES_KICKER: { label: "Four aces + 2, 3, 4", cat: "FOUR", ranks: [12], kickers: [0, 1, 2], help: "Four aces beside a 2, 3 or 4" },
  FOUR_2_3_4_KICKER: { label: "Four 2s, 3s, 4s + A to 4", cat: "FOUR", ranks: [0, 1, 2], kickers: [12, 0, 1, 2], help: "Four 2s, 3s or 4s beside an ace, 2, 3 or 4" },
  FOUR_ACES: { label: "Four aces", cat: "FOUR", ranks: [12], help: "All four aces" },
  FOUR_2_3_4: { label: "Four 2s, 3s, 4s", cat: "FOUR", ranks: [0, 1, 2], help: "Four 2s, 3s or 4s" },
  FOUR_5_K: { label: "Four 5s to kings", cat: "FOUR", ranks: [3, 4, 5, 6, 7, 8, 9, 10, 11], help: "Four of any rank from 5 to king" },
  FOUR_J_Q_K: { label: "Four jacks to kings", cat: "FOUR", ranks: [9, 10, 11], help: "Four jacks, queens or kings" },
  FOUR_5_10: { label: "Four 5s to 10s", cat: "FOUR", ranks: [3, 4, 5, 6, 7, 8], help: "Four of any rank from 5 to 10" },
  FOUR_ACES_EIGHTS: { label: "Four aces or eights", cat: "FOUR", ranks: [6, 12], help: "Four aces or four eights" },
  FOUR_SEVENS: { label: "Four sevens", cat: "FOUR", ranks: [5], help: "All four sevens" },
  FULL_HOUSE: { label: "Full house", cat: "FULL_HOUSE", help: "Three of a kind and a pair" },
  FLUSH: { label: "Flush", cat: "FLUSH", help: "Five of one suit" },
  STRAIGHT: { label: "Straight", cat: "STRAIGHT", help: "Five in a row" },
  THREE_OF_A_KIND: { label: "Three of a kind", cat: "THREE", help: "Three of one rank" },
  TWO_PAIR: { label: "Two pair", cat: "TWO_PAIR", help: "Two pairs" },
  JACKS_OR_BETTER: { label: "Jacks or better", cat: "PAIR", ranks: [9, 10, 11, 12], help: "A pair of jacks, queens, kings or aces" },
  TENS_OR_BETTER: { label: "Tens or better", cat: "PAIR", ranks: [8, 9, 10, 11, 12], help: "A pair of tens or higher" },
  KINGS_OR_BETTER: { label: "Kings or better", cat: "PAIR", ranks: [11, 12], help: "A pair of kings or aces" },
  ACES_OR_BETTER: { label: "Pair of aces", cat: "PAIR", ranks: [12], help: "A pair of aces" },
} as const satisfies Record<string, Omit<PayRow, "code">>;
const rows = (...codes: (keyof typeof ROWS)[]): PayRow[] => codes.map((code) => ({ code, ...ROWS[code] }));

export const GAMES: readonly PokerGame[] = [
  {
    id: "jacks-or-better", name: "Jacks or Better", deck: 52, deuces: false, start: "9-6",
    blurb: "The classic. A pair of jacks gets your bet back.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: [[2, 2, 7], [2, 2, 7], [2, 3, 3], 12, 11, 7, 4, 3, 2],
    tables: [
      { id: "9-6", pays: [800, 50, 25, 9, 6, 4, 3, 2, 1], published: 0.995439 },
      { id: "9-5", pays: [800, 50, 25, 9, 5, 4, 3, 2, 1], published: 0.984498 },
      { id: "8-6", pays: [800, 50, 25, 8, 6, 4, 3, 2, 1], published: 0.983927 },
      { id: "8-5", pays: [800, 50, 25, 8, 5, 4, 3, 2, 1], published: 0.972984 },
      { id: "7-5", pays: [800, 50, 25, 7, 5, 4, 3, 2, 1], published: 0.961472 },
      { id: "6-5", pays: [800, 50, 25, 6, 5, 4, 3, 2, 1], published: 0.949961 },
    ],
  },
  {
    id: "tens-or-better", name: "Tens or Better", deck: 52, deuces: false, start: "6-5",
    blurb: "Pairs of tens pay too.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "TENS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "6-5", pays: [800, 50, 25, 6, 5, 4, 3, 2, 1], published: 0.991388 },
      { id: "6-5-q20", pays: [800, 50, 20, 6, 5, 4, 3, 2, 1], published: 0.979598 },
    ],
  },
  {
    id: "bonus-poker", name: "Bonus Poker", deck: 52, deuces: false, start: "8-5",
    blurb: "Extra for four aces and four 2s, 3s or 4s.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: [[2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 3, 3], 12, 11, 8, 4, 3, 2],
    tables: [
      { id: "8-5", pays: [800, 50, 80, 40, 25, 8, 5, 4, 3, 2, 1], published: 0.991660 },
      { id: "7-5", pays: [800, 50, 80, 40, 25, 7, 5, 4, 3, 2, 1], published: 0.980147 },
      { id: "6-5", pays: [800, 50, 80, 40, 25, 6, 5, 4, 3, 2, 1], published: 0.968687 },
    ],
  },
  {
    id: "bonus-poker-deluxe", name: "Bonus Poker Deluxe", deck: 52, deuces: false, start: "9-6",
    blurb: "Every four of a kind pays 80.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: [[2, 2, 7], [2, 2, 7], [2, 3, 3], 12, 11, 7, 4, 3, 2],
    tables: [
      { id: "9-6", pays: [800, 50, 80, 9, 6, 4, 3, 1, 1], published: 0.996417 },
      { id: "9-5", pays: [800, 50, 80, 9, 5, 4, 3, 1, 1], published: 0.985495 },
      { id: "8-6", pays: [800, 50, 80, 8, 6, 4, 3, 1, 1], published: 0.984928 },
      { id: "8-5", pays: [800, 50, 80, 8, 5, 4, 3, 1, 1], published: 0.974009 },
      { id: "7-5", pays: [800, 50, 80, 7, 5, 4, 3, 1, 1], published: 0.962526 },
      { id: "6-5", pays: [800, 50, 80, 6, 5, 4, 3, 1, 1], published: 0.953611 },
    ],
  },
  {
    id: "double-bonus", name: "Double Bonus", deck: 52, deuces: false, start: "9-7-5",
    blurb: "Big fours, small two pair.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: [[2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 3, 3], 12, 10, 8, 4, 3, 2],
    tables: [
      { id: "10-7-5", pays: [800, 50, 160, 80, 50, 10, 7, 5, 3, 1, 1], published: 1.001725 },
      { id: "9-7-5", pays: [800, 50, 160, 80, 50, 9, 7, 5, 3, 1, 1], published: 0.991065 },
      { id: "10-6-5", pays: [800, 50, 160, 80, 50, 10, 6, 5, 3, 1, 1], published: 0.988845 },
      { id: "10-7-4", pays: [800, 50, 160, 80, 50, 10, 7, 4, 3, 1, 1], published: 0.988135 },
      { id: "9-6-5", pays: [800, 50, 160, 80, 50, 9, 6, 5, 3, 1, 1], published: 0.978062 },
      { id: "9-7-4", pays: [800, 50, 160, 80, 50, 9, 7, 4, 3, 1, 1], published: 0.977414 },
      { id: "9-6-4", pays: [800, 50, 160, 80, 50, 9, 6, 4, 3, 1, 1], published: 0.963754 },
      { id: "9-5-4", pays: [800, 50, 160, 80, 50, 9, 5, 4, 3, 1, 1], published: 0.952738 },
    ],
  },
  {
    id: "double-double-bonus", name: "Double Double Bonus", deck: 52, deuces: false, start: "9-6",
    blurb: "The kicker beside your aces matters.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES_KICKER", "FOUR_2_3_4_KICKER", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: [[2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 3, 3], 12, 10, 8, 4, 3, 2],
    tables: [
      { id: "10-6", pays: [800, 50, 400, 160, 160, 80, 50, 10, 6, 4, 3, 1, 1], published: 1.000670 },
      { id: "9-6", pays: [800, 50, 400, 160, 160, 80, 50, 9, 6, 4, 3, 1, 1], published: 0.989808 },
      { id: "8-6", pays: [800, 50, 400, 160, 160, 80, 50, 8, 6, 4, 3, 1, 1], published: 0.978949 },
      { id: "9-5", pays: [800, 50, 400, 160, 160, 80, 50, 9, 5, 4, 3, 1, 1], published: 0.978729 },
      { id: "8-5", pays: [800, 50, 400, 160, 160, 80, 50, 8, 5, 4, 3, 1, 1], published: 0.967861 },
      { id: "7-5", pays: [800, 50, 400, 160, 160, 80, 50, 7, 5, 4, 3, 1, 1], published: 0.957120 },
      { id: "6-5", pays: [800, 50, 400, 160, 160, 80, 50, 6, 5, 4, 3, 1, 1], published: 0.946569 },
    ],
  },
  {
    id: "triple-double-bonus", name: "Triple Double Bonus", deck: 52, deuces: false, start: "9-7",
    blurb: "Four aces with a kicker pays like a royal.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES_KICKER", "FOUR_2_3_4_KICKER", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: [2, 2, 2, 2, 2, 2, 2, 12, 10, 8, 4, 3, 2],
    tables: [
      { id: "9-7", pays: [800, 50, 800, 400, 160, 80, 50, 9, 7, 4, 2, 1, 1], published: 0.995778 },
      { id: "10-6", pays: [800, 50, 800, 400, 160, 80, 50, 10, 6, 4, 2, 1, 1], published: 0.992151 },
      { id: "9-6", pays: [800, 50, 800, 400, 160, 80, 50, 9, 6, 4, 2, 1, 1], published: 0.981540 },
      { id: "8-6", pays: [800, 50, 800, 400, 160, 80, 50, 8, 6, 4, 2, 1, 1], published: 0.971088 },
      { id: "9-5", pays: [800, 50, 800, 400, 160, 80, 50, 9, 5, 4, 2, 1, 1], published: 0.970204 },
      { id: "8-5", pays: [800, 50, 800, 400, 160, 80, 50, 8, 5, 4, 2, 1, 1], published: 0.959687 },
      { id: "7-5", pays: [800, 50, 800, 400, 160, 80, 50, 7, 5, 4, 2, 1, 1], published: 0.949178 },
      { id: "6-5", pays: [800, 50, 800, 400, 160, 80, 50, 6, 5, 4, 2, 1, 1], published: 0.938673 },
    ],
  },
  {
    id: "triple-bonus", name: "Triple Bonus", deck: 52, deuces: false, start: "10-7-5",
    blurb: "Needs a pair of kings.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "KINGS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "10-7-5", pays: [800, 50, 240, 120, 75, 10, 7, 5, 3, 1, 1], published: 0.999364 },
      { id: "11-7-4", pays: [800, 50, 240, 120, 75, 11, 7, 4, 3, 1, 1], published: 0.995881 },
      { id: "10-7-4", pays: [800, 50, 240, 120, 75, 10, 7, 4, 3, 1, 1], published: 0.985192 },
      { id: "9-7-4", pays: [800, 50, 240, 120, 75, 9, 7, 4, 3, 1, 1], published: 0.974504 },
      { id: "9-6-4", pays: [800, 50, 240, 120, 75, 9, 6, 4, 3, 1, 1], published: 0.958759 },
      { id: "9-5-4", pays: [800, 50, 240, 120, 75, 9, 5, 4, 3, 1, 1], published: 0.945334 },
    ],
  },
  {
    id: "triple-bonus-plus", name: "Triple Bonus Plus", deck: 52, deuces: false, start: "9-5",
    blurb: "Straight flushes pay 100.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "9-5", pays: [800, 100, 240, 120, 50, 9, 5, 4, 3, 1, 1], published: 0.998033 },
      { id: "8-5", pays: [800, 100, 240, 120, 50, 8, 5, 4, 3, 1, 1], published: 0.987272 },
      { id: "7-5", pays: [800, 100, 240, 120, 50, 7, 5, 4, 3, 1, 1], published: 0.976727 },
      { id: "6-5", pays: [800, 100, 240, 120, 50, 6, 5, 4, 3, 1, 1], published: 0.966186 },
    ],
  },
  {
    id: "super-double-bonus", name: "Super Double Bonus", deck: 52, deuces: false, start: "9-5",
    blurb: "Extra for four jacks, queens or kings.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES", "FOUR_J_Q_K", "FOUR_2_3_4", "FOUR_5_10", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "9-5", pays: [800, 80, 160, 120, 80, 50, 9, 5, 4, 3, 1, 1], published: 0.996946 },
      { id: "8-5", pays: [800, 80, 160, 120, 80, 50, 8, 5, 4, 3, 1, 1], published: 0.986863 },
      { id: "7-5", pays: [800, 80, 160, 120, 80, 50, 7, 5, 4, 3, 1, 1], published: 0.977708 },
      { id: "6-5", pays: [800, 80, 160, 120, 80, 50, 6, 5, 4, 3, 1, 1], published: 0.968710 },
    ],
  },
  {
    id: "super-aces", name: "Super Aces", deck: 52, deuces: false, start: "8-5",
    blurb: "Four aces pay 400.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "8-5", pays: [800, 60, 400, 80, 50, 8, 5, 4, 3, 1, 1], published: 0.999391 },
      { id: "7-5", pays: [800, 60, 400, 80, 50, 7, 5, 4, 3, 1, 1], published: 0.988516 },
      { id: "6-5", pays: [800, 60, 400, 80, 50, 6, 5, 4, 3, 1, 1], published: 0.977796 },
    ],
  },
  {
    id: "white-hot-aces", name: "White Hot Aces", deck: 52, deuces: false, start: "9-5",
    blurb: "Four aces pay 240, straight flushes 80.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES", "FOUR_2_3_4", "FOUR_5_K", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "9-5", pays: [800, 80, 240, 120, 50, 9, 5, 4, 3, 1, 1], published: 0.995716 },
      { id: "8-5", pays: [800, 80, 240, 120, 50, 8, 5, 4, 3, 1, 1], published: 0.984952 },
      { id: "7-5", pays: [800, 80, 240, 120, 50, 7, 5, 4, 3, 1, 1], published: 0.974405 },
      { id: "6-5", pays: [800, 80, 240, 120, 50, 6, 5, 4, 3, 1, 1], published: 0.963861 },
    ],
  },
  {
    id: "aces-and-eights", name: "Aces and Eights", deck: 52, deuces: false, start: "8-5",
    blurb: "Four aces, eights or sevens pay more.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_ACES_EIGHTS", "FOUR_SEVENS", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "8-5", pays: [800, 50, 80, 50, 25, 8, 5, 4, 3, 2, 1], published: 0.997818 },
      { id: "7-5", pays: [800, 50, 80, 50, 25, 7, 5, 4, 3, 2, 1], published: 0.986303 },
      { id: "7-5-q20", pays: [800, 50, 80, 50, 20, 7, 5, 4, 3, 2, 1], published: 0.977229 },
      { id: "6-5", pays: [800, 50, 80, 50, 25, 6, 5, 4, 3, 2, 1], published: 0.974894 },
    ],
  },
  {
    id: "all-american", name: "All American", deck: 52, deuces: false, start: "35-8",
    blurb: "Straights, flushes and full houses all pay the same.",
    rows: rows("ROYAL_FLUSH", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "JACKS_OR_BETTER"),
    carry: null,
    tables: [
      { id: "35-8", pays: [800, 200, 35, 8, 8, 8, 3, 1, 1], published: 0.995979 },
      { id: "30-8", pays: [800, 200, 30, 8, 8, 8, 3, 1, 1], published: 0.984898 },
      { id: "25-8", pays: [800, 200, 25, 8, 8, 8, 3, 1, 1], published: 0.973832 },
      { id: "40-7", pays: [800, 200, 40, 7, 7, 7, 3, 1, 1], published: 0.962650 },
      { id: "30-7", pays: [800, 200, 30, 7, 7, 7, 3, 1, 1], published: 0.940009 },
    ],
  },
  {
    id: "deuces-wild", name: "Deuces Wild", deck: 52, deuces: true, start: "25-16-10",
    blurb: "All four 2s are wild.",
    rows: rows("NATURAL_ROYAL", "FOUR_DEUCES", "WILD_ROYAL", "FIVE_OF_A_KIND", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND"),
    carry: [[2, 2, 4], [2, 2, 4], [2, 2, 4], [2, 3, 3], 12, 7, 5, 5, 3, 2],
    tables: [
      { id: "full-pay", pays: [800, 200, 25, 15, 9, 5, 3, 2, 2, 1], published: 1.007620 },
      { id: "25-16-10", pays: [800, 200, 25, 16, 10, 4, 4, 3, 2, 1], published: 0.997283 },
      { id: "25-15-10", pays: [800, 200, 25, 15, 10, 4, 4, 3, 2, 1], published: 0.994179 },
      { id: "20-12-9-5", pays: [800, 200, 20, 12, 9, 5, 3, 2, 2, 1], published: 0.989378 },
      { id: "25-15-9", pays: [800, 200, 25, 15, 9, 4, 4, 3, 2, 1], published: 0.989131 },
      { id: "20-15-9", pays: [800, 200, 20, 15, 9, 4, 4, 3, 2, 1], published: 0.979716 },
      { id: "20-12-10", pays: [800, 200, 20, 12, 10, 4, 4, 3, 2, 1], published: 0.975791 },
      { id: "25-16-13", pays: [800, 200, 25, 16, 13, 4, 3, 2, 2, 1], published: 0.967651 },
      { id: "20-10-8", pays: [800, 200, 20, 10, 8, 4, 4, 3, 2, 1], published: 0.959638 },
    ],
  },
  {
    id: "loose-deuces", name: "Loose Deuces", deck: 52, deuces: true, start: "12-8",
    blurb: "Four deuces pay 500.",
    rows: rows("NATURAL_ROYAL", "FOUR_DEUCES", "WILD_ROYAL", "FIVE_OF_A_KIND", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND"),
    carry: null,
    tables: [
      { id: "17-10", pays: [800, 500, 25, 17, 10, 4, 3, 2, 2, 1], published: 1.016039 },
      { id: "15-10", pays: [800, 500, 25, 15, 10, 4, 3, 2, 2, 1], published: 1.009695 },
      { id: "12-10", pays: [800, 500, 25, 12, 10, 4, 3, 2, 2, 1], published: 1.000195 },
      { id: "15-7", pays: [800, 500, 25, 15, 7, 4, 3, 2, 2, 1], published: 0.997807 },
      { id: "15-6", pays: [800, 500, 25, 15, 6, 4, 3, 2, 2, 1], published: 0.994218 },
      { id: "12-8", pays: [800, 500, 25, 12, 8, 4, 3, 2, 2, 1], published: 0.991952 },
      { id: "15-5", pays: [800, 500, 25, 15, 5, 4, 3, 2, 2, 1], published: 0.990722 },
    ],
  },
  {
    id: "double-deuces", name: "Double Deuces", deck: 52, deuces: true, start: "16-11",
    blurb: "Four deuces pay 400.",
    rows: rows("NATURAL_ROYAL", "FOUR_DEUCES", "WILD_ROYAL", "FIVE_OF_A_KIND", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND"),
    carry: null,
    tables: [
      { id: "16-11", pays: [800, 400, 25, 16, 11, 4, 3, 2, 2, 1], published: 0.996206 },
      { id: "16-10", pays: [800, 400, 25, 16, 10, 4, 3, 2, 2, 1], published: 0.991736 },
      { id: "15-10", pays: [800, 400, 25, 15, 10, 4, 3, 2, 2, 1], published: 0.988569 },
      { id: "15-9", pays: [800, 400, 25, 15, 9, 4, 3, 2, 2, 1], published: 0.984345 },
    ],
  },
  {
    id: "bonus-deuces", name: "Bonus Deuces Wild", deck: 52, deuces: true, start: "10-4-4-3",
    blurb: "Four deuces with an ace pay 400, five aces 80.",
    rows: rows("NATURAL_ROYAL", "FOUR_DEUCES_ACE", "FOUR_DEUCES", "WILD_ROYAL", "FIVE_ACES", "FIVE_3_4_5", "FIVE_6_K", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND"),
    carry: [2, 2, 2, 2, 2, 2, 2, 12, 7, 6, 4, 3, 2],
    tables: [
      { id: "10-4-4-3", pays: [800, 400, 200, 25, 80, 40, 20, 10, 4, 4, 3, 1, 1], published: 0.998603 },
      { id: "9-4-4-3", pays: [800, 400, 200, 25, 80, 40, 20, 9, 4, 4, 3, 1, 1], published: 0.994502 },
      { id: "8-4-4-3", pays: [800, 400, 200, 25, 80, 40, 20, 8, 4, 4, 3, 1, 1], published: 0.990625 },
      { id: "13-4-3-3", pays: [800, 400, 200, 25, 80, 40, 20, 13, 4, 3, 3, 1, 1], published: 0.988025 },
      { id: "11-4-3-3", pays: [800, 400, 200, 25, 80, 40, 20, 11, 4, 3, 3, 1, 1], published: 0.977988 },
      { id: "12-4-3-2", pays: [800, 400, 200, 25, 80, 40, 20, 12, 4, 3, 2, 1, 1], published: 0.962183 },
      { id: "9-4-3-2", pays: [800, 400, 200, 25, 80, 40, 20, 9, 4, 3, 2, 1, 1], published: 0.949412 },
    ],
  },
  {
    id: "joker-poker", name: "Joker Poker", deck: 53, deuces: false, start: "18-7-5",
    blurb: "A joker in the deck. Kings or better.",
    rows: rows("NATURAL_ROYAL", "FIVE_OF_A_KIND", "WILD_ROYAL", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "KINGS_OR_BETTER"),
    carry: [[2, 3, 4], [2, 3, 4], [2, 3, 4], [2, 3, 4], 2, 7, 6, 5, 4, 3, 2],
    tables: [
      { id: "20-7-5", pays: [800, 200, 100, 50, 20, 7, 5, 3, 2, 1, 1], published: 1.006463 },
      { id: "20-7-5-f150", pays: [800, 150, 80, 50, 20, 7, 5, 3, 2, 1, 1], published: 0.999763 },
      { id: "18-7-5", pays: [800, 200, 100, 50, 18, 7, 5, 3, 2, 1, 1], published: 0.989372 },
      { id: "16-6-5", pays: [800, 200, 100, 50, 16, 6, 5, 3, 2, 1, 1], published: 0.956729 },
      { id: "14-7-4", pays: [800, 200, 100, 50, 14, 7, 4, 3, 2, 1, 1], published: 0.940012 },
    ],
  },
  {
    id: "joker-two-pair", name: "Joker Poker Two Pair", deck: 53, deuces: false, start: "20-10-6",
    blurb: "A joker in the deck. Two pair or better.",
    rows: rows("NATURAL_ROYAL", "FIVE_OF_A_KIND", "WILD_ROYAL", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR"),
    carry: null,
    tables: [
      { id: "20-10-6", pays: [1000, 100, 50, 50, 20, 10, 6, 5, 2, 1], published: 0.999205 },
      { id: "16-8-5", pays: [800, 800, 100, 100, 16, 8, 5, 4, 2, 1], published: 0.985891 },
      { id: "16-8-5-r100", pays: [100, 800, 100, 100, 16, 8, 5, 4, 2, 1], published: 0.971923 },
      { id: "15-8-5-r100", pays: [100, 1000, 100, 40, 15, 8, 5, 4, 2, 1], published: 0.941713 },
    ],
  },
  {
    id: "joker-aces", name: "Joker Poker Aces", deck: 53, deuces: false, start: "20-9-5",
    blurb: "A joker in the deck. Aces or better.",
    rows: rows("NATURAL_ROYAL", "FIVE_OF_A_KIND", "WILD_ROYAL", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR", "ACES_OR_BETTER"),
    carry: null,
    tables: [
      { id: "20-9-5", pays: [800, 200, 100, 50, 20, 9, 5, 3, 2, 1, 1], published: 0.984185 },
      { id: "20-8-5", pays: [800, 200, 100, 50, 20, 8, 5, 3, 2, 1, 1], published: 0.968704 },
      { id: "20-7-5", pays: [800, 200, 100, 50, 20, 7, 5, 3, 2, 1, 1], published: 0.953229 },
    ],
  },
  {
    id: "double-joker", name: "Double Joker", deck: 54, deuces: false, start: "9-5-4",
    blurb: "Two jokers in the deck. Two pair or better.",
    rows: rows("NATURAL_ROYAL", "WILD_ROYAL", "FIVE_OF_A_KIND", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND", "TWO_PAIR"),
    carry: null,
    tables: [
      { id: "9-5-4", pays: [800, 100, 50, 25, 9, 5, 4, 3, 2, 1], published: 0.999704 },
      { id: "10-8-6", pays: [800, 100, 50, 25, 10, 8, 6, 4, 1, 1], published: 0.985976 },
      { id: "8-5-4", pays: [800, 100, 50, 25, 8, 5, 4, 3, 2, 1], published: 0.981005 },
    ],
  },
  {
    id: "deuces-and-joker", name: "Deuces and Joker", deck: 53, deuces: true, start: "9-6",
    blurb: "Five wild cards in the deck. All five pay 2,000.",
    rows: rows("FIVE_WILDS", "NATURAL_ROYAL", "FOUR_DEUCES", "WILD_ROYAL", "FIVE_OF_A_KIND", "STRAIGHT_FLUSH", "FOUR_OF_A_KIND", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE_OF_A_KIND"),
    carry: null,
    tables: [
      { id: "9-6", pays: [2000, 800, 25, 12, 9, 6, 3, 3, 3, 2, 1], published: 0.990675 },
      { id: "8-6", pays: [2000, 800, 25, 12, 8, 6, 3, 3, 3, 2, 1], published: 0.985175 },
      { id: "9-5", pays: [2000, 800, 25, 12, 9, 5, 3, 3, 3, 2, 1], published: 0.983528 },
      { id: "7-6", pays: [2000, 800, 25, 12, 7, 6, 3, 3, 3, 2, 1], published: 0.979686 },
      { id: "9-9", pays: [2000, 800, 25, 12, 9, 9, 3, 3, 3, 1, 1], published: 0.960607 },
    ],
  },
];
