import { GAMES, type PokerGame, type PokerTable } from "./catalogue";
import { COIN_VALUES, MAX_COINS, MAX_STAKE, TIMES, TIMES_ONE_IN, gameOf, modeOf, payPerCoin, type Play } from "./engine";
import { RETURNS } from "./returns";

// What the menu, the table and the operator's page say about a bet.

export const stakeOf = (b: Pick<Play, "mode" | "lines" | "coins" | "coinValue">): number => (b.coins + modeOf(b.mode)!.extra) * b.lines * b.coinValue;
/** Coin values that keep this bet within the limit. */
export const coinValuesFor = (b: Pick<Play, "mode" | "lines" | "coins">): number[] => COIN_VALUES.filter((v) => stakeOf({ ...b, coinValue: v }) <= MAX_STAKE);
export const canPlay = (game: PokerGame, mode: string): boolean => mode !== "carry" || game.carry !== null;

/** The nearest bet that is on offer. */
export function fitBet<B extends Omit<Play, "table">>(b: B): B {
  const mode = modeOf(b.mode)!;
  const lines = mode.lines.includes(b.lines) ? b.lines : ([...mode.lines].reverse().find((n) => n <= b.lines) ?? mode.lines[0]!);
  const coins = mode.extra > 0 ? MAX_COINS : Math.min(MAX_COINS, Math.max(1, b.coins));
  const game = canPlay(gameOf(b.game)!, b.mode) ? b.game : GAMES.find((g) => g.carry)!.id;
  const values = coinValuesFor({ mode: b.mode, lines, coins });
  return { ...b, game, lines, coins, coinValue: values.includes(b.coinValue) ? b.coinValue : ([...values].reverse().find((v) => v <= b.coinValue) ?? values[0]!) };
}

/** Return of a Lucky Times bet as a share of the plain one: the sixth coin against the average multiplier. */
export const TIMES_FACTOR = ((1 + (TIMES.reduce((a, t) => a + t.times * t.weight, 0) / 100 - 1) / TIMES_ONE_IN) * MAX_COINS) / (MAX_COINS + modeOf("times")!.extra);

/** Exact return with perfect play. */
export function returnOf(game: string, table: string, bet: Pick<Play, "mode" | "lines" | "coins">): number {
  const r = RETURNS[game]![table]!;
  if (bet.mode === "carry") return r.carry![modeOf("carry")!.lines.indexOf(bet.lines)]!;
  if (bet.mode === "times") return r.rtp * TIMES_FACTOR;
  return bet.coins < MAX_COINS ? r.short : r.rtp;
}
export const percent = (r: number, digits = 2): string => `${(r * 100).toFixed(digits)}%`;

export const payFor = (game: PokerGame, table: PokerTable, row: number, coins: number, coinValue = 1): number => payPerCoin(game, table, row, coins) * coins * coinValue;

/** How far results swing around the average, from the standard deviation of a hand. */
export const swings = (game: string, table: string): "Low" | "Medium" | "High" => {
  const { sd } = RETURNS[game]![table]!;
  return sd < 4.8 ? "Low" : sd < 6 ? "Medium" : "High";
};

const EXTRA: Record<string, string> = { q20: "quads 20", f150: "five of a kind 150", r100: "royal 100" };
/** "9-6" as players write it: 9/6. */
export function tableName(id: string): string {
  if (id === "full-pay") return "Full pay";
  const [, pays, extra] = /^([\d-]+?)(?:-([a-z]\d+))?$/.exec(id)!;
  return pays!.replace(/-/g, "/") + (extra ? `, ${EXTRA[extra]}` : "");
}
