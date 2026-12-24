// Plays any slot described by a studio game_config.json (schema_version 1). Nothing here knows a particular game.
// Pure: every random number comes from the `draw` it is given, so the same seeds always give the same round.
//
// The app replays every round on the player's device with this same file. mobile/src/services/slotGameEngine.ts is a
// copy; `npm run slots -- sync` in demo/ refreshes it and a backend test fails when the two differ.
//
// Supported: cyclic weighted reels, fixed lines paid from the left (best win per line), a substituting wild, free games
// on their own reels with a fixed wild multiplier, hold and spin with cash and fixed jackpots, rising tide (waves of
// coins into a chest that pearls multiply), and a maximum win.
// Anything else in a config is refused by name. Playing a rule wrongly would be worse than not playing the game.

type Json = Record<string, unknown>;

export interface SlotLine {
  id: string;
  /** Row of each reel, 0 at the top. */
  rows: number[];
}
export interface Strip {
  symbols: string[];
  weights: number[];
  total: number;
}
export interface FreeGames {
  symbol: string;
  min: number;
  spins: number;
  reels: Strip[];
  wildMultiplier: number;
}
export interface Prize {
  symbol: string;
  weight: number;
  /** Times the bet. 0 is the blank. */
  x: number;
  jackpot: boolean;
}
export interface HoldAndSpin {
  symbol: string;
  min: number;
  respins: number;
  prizes: Prize[];
}
/** One thing a wave can leave on a cell. */
export interface TidePrize {
  symbol: string;
  weight: number;
  kind: "blank" | "coin" | "pearl" | "fixed";
  /** Coin: credits at line multiplier 1. Pearl: what it adds to the chest's multiplier. Fixed: times the bet. */
  value: number;
}
/** A set number of waves over the whole board. Nothing is held between waves and nothing adds a wave. */
export interface RisingTide {
  symbol: string;
  min: number;
  waves: number;
  prizes: TidePrize[];
}
export type FeatureKind = "free" | "hold" | "tide";
export interface SlotGame {
  id: string;
  rows: number;
  symbols: string[];
  bets: { credits: number; multiplier: number }[];
  reels: Strip[];
  lines: SlotLine[];
  /** Credits by count at line multiplier 1. */
  pays: { symbol: string; awards: Record<number, number> }[];
  wild: string | null;
  substitutes: string[];
  maxWinX: number;
  features: FeatureKind[];
  free: FreeGames | null;
  hold: HoldAndSpin | null;
  tide: RisingTide | null;
}

/** Whole number in [0, n), different for every label. */
export type Draw = (label: string, n: number) => number;

export interface LineWin {
  line: string;
  symbol: string;
  count: number;
  multiplier: number;
  win: number;
  /** Winning cells as [reel, row]. */
  cells: [number, number][];
}
export interface SlotSpin {
  stops: number[];
  /** grid[row][reel] */
  grid: string[][];
  wins: LineWin[];
  win: number;
}
export interface HeldPrize {
  row: number;
  reel: number;
  symbol: string;
  win: number;
}
export interface TideItem extends HeldPrize {
  kind: "coin" | "pearl" | "fixed";
}
export interface TideRound {
  /** The coins that started it, now with values. */
  start: TideItem[];
  waves: TideItem[][];
  /** Coins in the chest, before its multiplier. */
  chest: number;
  multiplier: number;
  /** Fixed prizes, which the chest does not multiply. */
  fixed: number;
  win: number;
}
export interface SlotRound {
  bet: number;
  base: SlotSpin;
  free: { spins: SlotSpin[]; win: number } | null;
  hold: { start: HeldPrize[]; respins: HeldPrize[][]; win: number } | null;
  tide: TideRound | null;
  /** Before the maximum win. */
  uncapped: number;
  total: number;
}

export class UnsupportedSlotGame extends Error {
  constructor(readonly reasons: string[]) {
    super(reasons.join("; "));
  }
}

// ── reading a config ─────────────────────────────────────────────────────────
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

export function readSlotGame(config: unknown): SlotGame {
  const no: string[] = [];
  const obj = (v: unknown, at: string): Json => {
    if (isObj(v)) return v;
    no.push(`${at} is missing`);
    return {};
  };
  const list = (v: unknown, at: string): unknown[] => {
    if (Array.isArray(v) && v.length > 0) return v;
    no.push(`${at} is missing or empty`);
    return [];
  };
  const whole = (v: unknown, at: string, min = 1): number => {
    if (typeof v === "number" && Number.isSafeInteger(v) && v >= min) return v;
    no.push(`${at} must be a whole number of at least ${min}`);
    return min;
  };
  const text = (v: unknown, at: string): string => {
    if (typeof v === "string" && v.length > 0) return v;
    no.push(`${at} is missing`);
    return "";
  };
  /** Any key that is not listed could change the game, so it is refused. */
  const only = (o: Json, at: string, keys: string[]) => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) no.push(`${at}.${k} is not supported`);
  };
  const fixed = (o: Json, at: string, key: string, allowed: unknown[]) => {
    if (o[key] !== undefined && !allowed.includes(o[key])) no.push(`${at}.${key} = ${JSON.stringify(o[key])} is not supported`);
  };

  const c = obj(config, "config");
  only(c, "config", ["schema_version", "game_id", "content_version", "math_intent", "bet_model", "symbols", "reels", "evaluators", "paytables", "features", "concepts"]);
  if (c.schema_version !== 1) no.push(`schema_version ${JSON.stringify(c.schema_version)} is not supported`);
  const id = text(c.game_id, "game_id");
  if (!/^[a-z0-9_]{1,40}$/.test(id)) no.push("game_id must be lower-case letters, digits and underscores");

  const betModel = obj(c.bet_model, "bet_model");
  only(betModel, "bet_model", ["credits_per_spin", "bet_levels", "lines", "max_win"]);
  const bets = list(betModel.bet_levels, "bet_model.bet_levels").map((v, i) => {
    const b = obj(v, `bet_levels[${i}]`);
    only(b, `bet_levels[${i}]`, ["credits", "line_multiplier"]);
    return { credits: whole(b.credits, `bet_levels[${i}].credits`), multiplier: whole(b.line_multiplier, `bet_levels[${i}].line_multiplier`) };
  });
  if (bets.some((b) => b.credits * bets[0]!.multiplier !== bets[0]!.credits * b.multiplier)) no.push("bet levels must all cost the same per line multiplier");
  const maxWin = obj(betModel.max_win, "bet_model.max_win");
  only(maxWin, "max_win", ["x_bet"]);
  const maxWinX = whole(maxWin.x_bet, "max_win.x_bet");

  const symbols = list(obj(c.symbols, "symbols").list, "symbols.list").map((v, i) => text(obj(v, `symbols[${i}]`).id, `symbols[${i}].id`));
  const known = (v: unknown, at: string): string => {
    const s = text(v, at);
    if (s && !symbols.includes(s)) no.push(`${at} names an unknown symbol ${s}`);
    return s;
  };

  const reelCfg = obj(c.reels, "reels");
  only(reelCfg, "reels", ["reel_count", "window", "reel_strips"]);
  const windowCfg = obj(reelCfg.window, "reels.window");
  only(windowCfg, "window", ["rows"]);
  const rows = whole(windowCfg.rows, "window.rows");
  const reelCount = whole(reelCfg.reel_count, "reels.reel_count");
  if (rows > 6 || reelCount > 8) no.push("more than 8 reels or 6 rows is not supported");
  const strips = (v: unknown, at: string): Strip[] => {
    const out = list(v, at).map((s, r) => {
      const strip = obj(s, `${at}[${r}]`);
      only(strip, `${at}[${r}]`, ["id", "stop_model", "stops"]);
      fixed(strip, `${at}[${r}]`, "stop_model", ["cyclic_weighted_stops"]);
      const stops = list(strip.stops, `${at}[${r}].stops`).map((x, i) => {
        const stop = obj(x, `${at}[${r}].stops[${i}]`);
        only(stop, `${at}[${r}].stops[${i}]`, ["raw_symbol_id", "weight"]);
        return { symbol: known(stop.raw_symbol_id, `${at}[${r}].stops[${i}]`), weight: whole(stop.weight ?? 1, `${at}[${r}].stops[${i}].weight`, 0) };
      });
      const weights = stops.map((x) => x.weight);
      const total = weights.reduce((a, b) => a + b, 0);
      if (total < 1 || total > 0xffffffff || stops.length < rows) no.push(`${at}[${r}] cannot be spun`);
      return { symbols: stops.map((x) => x.symbol), weights, total };
    });
    if (out.length !== reelCount) no.push(`${at} must have ${reelCount} reels`);
    return out;
  };
  const reels = strips(reelCfg.reel_strips, "reel_strips");

  // Paylines
  const evaluators = list(c.evaluators, "evaluators").map((e) => obj(e, "evaluator"));
  for (const e of evaluators) if (e.type !== "evaluator.paylines") no.push(`${String(e.type)} is not supported`);
  if (evaluators.length > 1) no.push("more than one evaluator is not supported");
  const ev = obj(evaluators[0]?.params, "evaluator.params");
  only(ev, "evaluator.params", ["wild_symbol_id", "wild_substitutes", "paytable_ref"]);
  fixed(ev, "evaluator.params", "paytable_ref", ["paytables.paylines"]);
  const wild = ev.wild_symbol_id === undefined ? null : known(ev.wild_symbol_id, "wild_symbol_id");
  const substitutes = wild ? list(ev.wild_substitutes, "wild_substitutes").map((s) => known(s, "wild_substitutes")) : [];
  const paytables = obj(c.paytables, "paytables");
  only(paytables, "paytables", ["paylines"]);
  const paylines = obj(paytables.paylines, "paytables.paylines");
  only(paylines, "paylines", ["direction", "rule", "lines", "pays"]);
  fixed(paylines, "paylines", "direction", ["LTR"]);
  fixed(paylines, "paylines", "rule", ["highest_only"]);
  const lines = list(paylines.lines, "paylines.lines").map((v, i) => {
    const l = obj(v, `lines[${i}]`);
    const at = `lines[${i}]`;
    only(l, at, ["id", "positions"]);
    const positions = list(l.positions, `${at}.positions`) as [number, number][];
    const ok = positions.length === reelCount && positions.every((p, r) => Array.isArray(p) && p[0] === r && Number.isInteger(p[1]) && p[1] >= 0 && p[1] < rows);
    if (!ok) no.push(`${at} must name one row on every reel, left to right`);
    return { id: text(l.id, `${at}.id`), rows: ok ? positions.map((p) => p[1]) : [] };
  });
  const pays = list(paylines.pays, "paylines.pays").map((v, i) => {
    const p = obj(v, `pays[${i}]`);
    only(p, `pays[${i}]`, ["symbol_id", "count_to_award"]);
    const awards: Record<number, number> = {};
    for (const [n, a] of Object.entries(obj(p.count_to_award, `pays[${i}].count_to_award`))) awards[Number(n)] = whole(a, `pays[${i}] for ${n}`, 0);
    return { symbol: known(p.symbol_id, `pays[${i}].symbol_id`), awards };
  });
  if (wild && pays.some((p) => p.symbol === wild)) no.push("a wild with its own pays is not supported");

  // Features and what starts them
  const concepts = (Array.isArray(c.concepts) ? c.concepts : []).map((v) => obj(v, "concept"));
  const features = (Array.isArray(c.features) ? c.features : []).map((v) => obj(v, "feature"));
  for (const f of features) only(f, `feature ${String(f.key)}`, ["key", "type", "order", "params"]);
  for (const k of concepts) only(k, `concept ${String(k.key)}`, ["key", "type", "order", "scope", "params"]);
  const trigger = (key: string): { symbol: string; min: number } => {
    const rules = concepts.filter((k) => k.type === "concept.trigger_if" && obj(k.params, "trigger.params").feature_key === key);
    if (rules.length !== 1) no.push(`${key} needs exactly one trigger`);
    const params = obj(rules[0]?.params, `${key} trigger`);
    only(params, `${key} trigger`, ["feature_key", "conditions"]);
    if (rules[0]) fixed(rules[0], `${key} trigger`, "scope", ["base"]);
    const conditions = list(params.conditions, `${key} trigger conditions`);
    if (conditions.length !== 1) no.push(`${key} must start from one symbol count`);
    const cond = obj(conditions[0], `${key} trigger condition`);
    only(cond, `${key} trigger condition`, ["source", "min_count", "symbol_id"]);
    fixed(cond, `${key} trigger condition`, "source", ["canonical_grid"]);
    return { symbol: known(cond.symbol_id, `${key} trigger symbol`), min: whole(cond.min_count, `${key} trigger count`) };
  };

  let free: FreeGames | null = null;
  let hold: HoldAndSpin | null = null;
  let tide: RisingTide | null = null;
  const order: { kind: FeatureKind; order: number }[] = [];
  let freeVariant = "";
  for (const f of features) {
    const key = text(f.key, "feature.key");
    const p = obj(f.params, `${key}.params`);
    if (f.type === "feature.free_games" && !free) {
      // max_extra_spins only bounds retriggers, and a rule that awards one would be refused below.
      only(p, key, ["trigger_policy_by_bet", "max_extra_spins", "variants"]);
      const variants = Object.entries(obj(p.variants, `${key}.variants`));
      if (variants.length !== 1) no.push(`${key} with ${variants.length} variants is not supported`);
      const [name, body] = variants[0] ?? ["", {}];
      freeVariant = name;
      for (const row of list(p.trigger_policy_by_bet, `${key}.trigger_policy_by_bet`)) {
        const options = list(obj(row, key).options, `${key} options`).map((o) => obj(o, key).id);
        if (options.length !== 1 || options[0] !== name) no.push(`${key} with a choice of variants is not supported`);
      }
      const v = obj(body, `${key}.${name}`);
      only(v, `${key}.${name}`, ["initial_spins", "reelset_selection"]);
      const sel = obj(v.reelset_selection, `${key}.reelset_selection`);
      only(sel, `${key}.reelset_selection`, ["mode", "sets"]);
      fixed(sel, `${key}.reelset_selection`, "mode", ["single"]);
      const sets = list(sel.sets, `${key}.sets`);
      if (sets.length !== 1) no.push(`${key} with several reel sets is not supported`);
      const spins = whole(v.initial_spins, `${key}.initial_spins`);
      if (spins > 200) no.push(`${key} with more than 200 spins is not supported`);
      free = { ...trigger(key), spins, reels: strips(obj(sets[0], `${key}.sets[0]`).reel_strips, `${key}.reel_strips`), wildMultiplier: 1 };
      order.push({ kind: "free", order: Number(f.order) || 0 });
    } else if (f.type === "feature.hold_and_spin" && !hold) {
      only(p, key, ["type", "grid", "initial_respins", "trigger_count", "shuffle_mode", "blank_symbol", "grand_symbol", "default_reel", "prize_values", "seed_cells"]);
      if (p.type !== "individual_reels") no.push(`${key}.type = ${JSON.stringify(p.type)} is not supported`);
      if (p.seed_cells !== "landed") no.push(`${key}.seed_cells must be "landed"`);
      const g = obj(p.grid, `${key}.grid`);
      if (g.rows !== rows || g.cols !== reelCount) no.push(`${key} must use the same board as the reels`);
      const values = obj(p.prize_values, `${key}.prize_values`);
      const blank = p.blank_symbol ?? "BLANK";
      const prizes = list(p.default_reel, `${key}.default_reel`).map((v) => {
        const s = obj(v, `${key}.default_reel`);
        only(s, `${key}.default_reel`, ["symbol", "weight"]);
        const symbol = text(s.symbol, `${key}.default_reel.symbol`);
        const weight = whole(s.weight, `${key} weight of ${symbol}`, 0);
        if (symbol === blank) return { symbol, weight, x: 0, jackpot: false };
        const val = obj(values[symbol], `${key} value of ${symbol}`);
        const jackpot = val.type === "jackpot";
        if (!jackpot && val.type !== "credit_multiplier") no.push(`${key} prize type ${JSON.stringify(val.type)} is not supported`);
        only(val, `${key} value of ${symbol}`, ["type", jackpot ? "seed" : "value"]);
        return { symbol, weight, x: whole(jackpot ? val.seed : val.value, `${key} value of ${symbol}`), jackpot };
      });
      if (!prizes.some((x) => x.x > 0 && x.weight > 0)) no.push(`${key} has no prizes`);
      if (!prizes.some((x) => x.x === 0 && x.weight > 0)) no.push(`${key} has no blank`);
      const start = trigger(key);
      if (p.trigger_count !== undefined && p.trigger_count !== start.min) no.push(`${key} states two different trigger counts`);
      hold = { ...start, respins: whole(p.initial_respins, `${key}.initial_respins`), prizes };
      if (hold.respins > 20) no.push(`${key} with more than 20 respins is not supported`);
      order.push({ kind: "hold", order: Number(f.order) || 0 });
    } else if (f.type === "feature.rising_tide" && !tide) {
      only(p, key, ["waves", "cell", "values"]);
      const values = obj(p.values, `${key}.values`);
      const kinds: Record<string, TidePrize["kind"]> = { credits: "coin", chest_multiplier: "pearl", jackpot: "fixed" };
      const prizes = list(p.cell, `${key}.cell`).map((v): TidePrize => {
        const s = obj(v, `${key}.cell`);
        only(s, `${key}.cell`, ["symbol", "weight"]);
        const symbol = text(s.symbol, `${key}.cell.symbol`);
        const weight = whole(s.weight, `${key} weight of ${symbol}`, 0);
        if (symbol === "BLANK") return { symbol, weight, kind: "blank", value: 0 };
        const val = obj(values[symbol], `${key} value of ${symbol}`);
        const kind = kinds[String(val.type)];
        if (!kind) no.push(`${key} prize type ${JSON.stringify(val.type)} is not supported`);
        const field = kind === "fixed" ? "x_bet" : "value";
        only(val, `${key} value of ${symbol}`, ["type", field]);
        return { symbol, weight, kind: kind ?? "coin", value: whole(val[field], `${key} value of ${symbol}`) };
      });
      if (!prizes.some((x) => x.kind === "coin" && x.weight > 0)) no.push(`${key} has no coins`);
      if (!prizes.some((x) => x.kind === "blank" && x.weight > 0)) no.push(`${key} has no blank`);
      tide = { ...trigger(key), waves: whole(p.waves, `${key}.waves`), prizes };
      if (tide.waves > 20) no.push(`${key} with more than 20 waves is not supported`);
      order.push({ kind: "tide", order: Number(f.order) || 0 });
    } else no.push(`${String(f.type)} ${free || hold || tide ? "a second time " : ""}is not supported`);
  }

  for (const k of concepts) {
    const p = obj(k.params, `${String(k.key)}.params`);
    if (k.type === "concept.trigger_if") {
      if (!features.some((f) => f.key === p.feature_key)) no.push(`${String(k.key)} starts an unknown feature`);
    } else if (k.type === "concept.feature_meter") {
      // Read as "wins with a wild pay x N in free games": a meter that never moves.
      const at = String(k.key);
      only(p, at, ["meter_id", "scope", "apply_as", "increment_by", "increment_amount", "fire_when", "default_wild_multiplier", "present_in_variants", "start"]);
      const m = whole(p.default_wild_multiplier, `${at}.default_wild_multiplier`);
      const table = list(obj(p.start, `${at}.start`).by_bet_table, `${at}.start.by_bet_table`).map((r) => obj(r, at).value);
      const constant = k.scope === "feature:free_games" && p.apply_as === "wild_multiplier" && p.increment_amount === 0 && table.every((v) => v === m);
      const here = !Array.isArray(p.present_in_variants) || p.present_in_variants.includes(freeVariant);
      if (!constant || !here || !free || free.wildMultiplier !== 1) no.push(`${at}: only a fixed wild multiplier in free games is supported`);
      else free.wildMultiplier = m;
    } else if (k.type === "concept.jackpots") {
      only(p, String(k.key), ["tiers"]);
      for (const v of list(p.tiers, "jackpot tiers")) {
        const tier = obj(v, "jackpot tier");
        const name = String(tier.name);
        only(tier, `jackpot ${name}`, ["name", "type", "base_seed", "base_denomination", "scale_by_bet"]);
        if (tier.type !== "static" || tier.scale_by_bet !== true) no.push(`jackpot ${name}: only fixed jackpots that grow with the bet are supported`);
        const x = hold?.prizes.find((q) => q.symbol === name)?.x;
        if (x !== undefined && Number(tier.base_seed) !== x * Number(tier.base_denomination)) no.push(`jackpot ${name} has two different values`);
      }
    } else no.push(`${String(k.type)} is not supported`);
  }

  if (no.length) throw new UnsupportedSlotGame([...new Set(no)].slice(0, 12));
  const sorted = order.sort((a, b) => a.order - b.order).map((o) => o.kind);
  return { id, rows, symbols, bets, reels, lines, pays, wild, substitutes, maxWinX, features: sorted, free, hold, tide };
}

// ── playing ──────────────────────────────────────────────────────────────────
function pick(weights: readonly number[], total: number, u: number): number {
  let left = u;
  for (let i = 0; i < weights.length; i++) {
    if (left < weights[i]!) return i;
    left -= weights[i]!;
  }
  throw new Error(`draw ${u} is outside ${total}`);
}

export const windowOf = (reels: readonly Strip[], stops: readonly number[], rows: number): string[][] =>
  Array.from({ length: rows }, (_, row) => reels.map((s, r) => s.symbols[(stops[r]! + row) % s.symbols.length]!));

/** The best reading of one line: wilds count as whichever symbol pays most. */
export function lineAward(game: SlotGame, symbols: readonly string[], wildMultiplier: number): { symbol: string; count: number; award: number; multiplier: number } | null {
  let best: { symbol: string; count: number; award: number; multiplier: number } | null = null;
  for (const p of game.pays) {
    const subs = game.wild !== null && game.substitutes.includes(p.symbol);
    let count = 0;
    let wilds = 0;
    for (const s of symbols) {
      if (subs && s === game.wild) wilds++;
      else if (s !== p.symbol) break;
      count++;
    }
    const multiplier = wilds > 0 ? wildMultiplier : 1;
    const award = (p.awards[count] ?? 0) * multiplier;
    if (award > 0 && (!best || award > best.award)) best = { symbol: p.symbol, count, award, multiplier };
  }
  return best;
}

function spin(game: SlotGame, reels: readonly Strip[], betMultiplier: number, wildMultiplier: number, label: string, draw: Draw): SlotSpin {
  const stops = reels.map((s, r) => pick(s.weights, s.total, draw(`${label}:reel:${r}`, s.total)));
  const grid = windowOf(reels, stops, game.rows);
  const wins: LineWin[] = [];
  for (const line of game.lines) {
    const hit = lineAward(game, line.rows.map((row, r) => grid[row]![r]!), wildMultiplier);
    if (!hit) continue;
    wins.push({
      line: line.id,
      symbol: hit.symbol,
      count: hit.count,
      multiplier: hit.multiplier,
      win: hit.award * betMultiplier,
      cells: line.rows.slice(0, hit.count).map((row, r) => [r, row]),
    });
  }
  return { stops, grid, wins, win: wins.reduce((a, w) => a + w.win, 0) };
}

export const cellsOf = (grid: readonly (readonly string[])[], symbol: string): { row: number; reel: number }[] =>
  grid.flatMap((line, row) => line.flatMap((s, reel) => (s === symbol ? [{ row, reel }] : [])));

export function playSlot(game: SlotGame, bet: number, draw: Draw): SlotRound {
  const level = game.bets.find((b) => b.credits === bet);
  if (!level) throw new Error("not a bet of this game");
  const base = spin(game, game.reels, level.multiplier, 1, "base", draw);
  let free: SlotRound["free"] = null;
  let hold: SlotRound["hold"] = null;
  let tide: TideRound | null = null;

  for (const kind of game.features) {
    if (kind === "free" && game.free && cellsOf(base.grid, game.free.symbol).length >= game.free.min) {
      const f = game.free;
      const spins = Array.from({ length: f.spins }, (_, i) => spin(game, f.reels, level.multiplier, f.wildMultiplier, `free:${i}`, draw));
      free = { spins, win: spins.reduce((a, s) => a + s.win, 0) };
    }
    if (kind === "hold" && game.hold) {
      const h = game.hold;
      const seeds = cellsOf(base.grid, h.symbol);
      if (seeds.length < h.min) continue;
      const all = h.prizes.map((p) => p.weight);
      const allTotal = all.reduce((a, b) => a + b, 0);
      const paying = h.prizes.map((p) => (p.x > 0 ? p.weight : 0));
      const payingTotal = paying.reduce((a, b) => a + b, 0);
      const land = (cell: { row: number; reel: number }, i: number): HeldPrize => ({ ...cell, symbol: h.prizes[i]!.symbol, win: h.prizes[i]!.x * bet });
      const start = seeds.map((c) => land(c, pick(paying, payingTotal, draw(`hold:start:${c.row}:${c.reel}`, payingTotal))));
      const taken = new Set(seeds.map((c) => `${c.row}:${c.reel}`));
      const respins: HeldPrize[][] = [];
      for (let left = h.respins, n = 0; left > 0 && taken.size < game.rows * game.reels.length; n++) {
        left--;
        const landed: HeldPrize[] = [];
        for (let row = 0; row < game.rows; row++) {
          for (let reel = 0; reel < game.reels.length; reel++) {
            if (taken.has(`${row}:${reel}`)) continue;
            const i = pick(all, allTotal, draw(`hold:${n}:${row}:${reel}`, allTotal));
            if (h.prizes[i]!.x > 0) landed.push(land({ row, reel }, i));
          }
        }
        landed.forEach((p) => taken.add(`${p.row}:${p.reel}`));
        if (landed.length) left = h.respins;
        respins.push(landed);
      }
      hold = { start, respins, win: [start, ...respins].flat().reduce((a, p) => a + p.win, 0) };
    }
    if (kind === "tide" && game.tide) {
      const t = game.tide;
      const seeds = cellsOf(base.grid, t.symbol);
      if (seeds.length < t.min) continue;
      const weights = (kinds: TidePrize["kind"][] | null) => t.prizes.map((p) => (!kinds || kinds.includes(p.kind) ? p.weight : 0));
      const any = weights(null);
      const anyTotal = any.reduce((a, b) => a + b, 0);
      const coin = weights(["coin"]);
      const coinTotal = coin.reduce((a, b) => a + b, 0);
      let chest = 0;
      let multiplier = 1;
      let fixed = 0;
      const land = (row: number, reel: number, i: number): TideItem[] => {
        const p = t.prizes[i]!;
        if (p.kind === "blank") return [];
        const win = p.kind === "coin" ? p.value * level.multiplier : p.kind === "fixed" ? p.value * bet : 0;
        if (p.kind === "coin") chest += win;
        else if (p.kind === "fixed") fixed += win;
        else multiplier += p.value;
        return [{ row, reel, symbol: p.symbol, win, kind: p.kind }];
      };
      const start = seeds.flatMap((c) => land(c.row, c.reel, pick(coin, coinTotal, draw(`tide:start:${c.row}:${c.reel}`, coinTotal))));
      const waves = Array.from({ length: t.waves }, (_, n) =>
        base.grid.flatMap((line, row) => line.flatMap((_s, reel) => land(row, reel, pick(any, anyTotal, draw(`tide:${n}:${row}:${reel}`, anyTotal))))),
      );
      tide = { start, waves, chest, multiplier, fixed, win: chest * multiplier + fixed };
    }
  }
  const uncapped = base.win + (free?.win ?? 0) + (hold?.win ?? 0) + (tide?.win ?? 0);
  return { bet, base, free, hold, tide, uncapped, total: Math.min(uncapped, game.maxWinX * bet) };
}

// ── the exact return ─────────────────────────────────────────────────────────
export interface SlotMath {
  /** Share of the bet paid back in the long run, before the maximum win trims the rarest rounds. */
  rtp: number;
  parts: { lines: number; free: number; hold: number; tide: number };
  freeChance: number;
  holdChance: number;
  tideChance: number;
  /** Chance per spin that at least one of each fixed prize of the rising tide washes in. */
  tidePrizes: Record<string, number>;
}

/** Worked out from the reels and prizes themselves, never from a figure stated in the config. */
export function slotMath(game: SlotGame): SlotMath {
  const bet = game.bets[0]!;
  const lines = (reels: readonly Strip[], wildMultiplier: number): number => {
    const seen = new Map<string, number>();
    let sum = 0;
    for (const line of game.lines) {
      const chances = line.rows.map((row, r) => {
        const s = reels[r]!;
        const m = new Map<string, number>();
        s.weights.forEach((w, i) => {
          const sym = s.symbols[(i + row) % s.symbols.length]!;
          m.set(sym, (m.get(sym) ?? 0) + w / s.total);
        });
        return [...m].filter(([, p]) => p > 0).sort(([a], [b]) => (a < b ? -1 : 1));
      });
      const key = JSON.stringify(chances);
      let ev = seen.get(key);
      if (ev === undefined) {
        ev = 0;
        const walk = (r: number, p: number, got: string[]) => {
          if (r === chances.length) ev! += p * (lineAward(game, got, wildMultiplier)?.award ?? 0);
          else for (const [s, q] of chances[r]!) walk(r + 1, p * q, [...got, s]);
        };
        walk(0, 1, []);
        seen.set(key, ev);
      }
      sum += ev;
    }
    return (sum * bet.multiplier) / bet.credits;
  };
  /** Chance of each number of `symbol` in the base window. */
  const counts = (symbol: string): number[] => {
    let dist = [1];
    for (const s of game.reels) {
      const reel = Array<number>(game.rows + 1).fill(0);
      s.weights.forEach((w, i) => {
        let n = 0;
        for (let row = 0; row < game.rows; row++) if (s.symbols[(i + row) % s.symbols.length] === symbol) n++;
        reel[n]! += w / s.total;
      });
      const next = Array<number>(dist.length + game.rows).fill(0);
      dist.forEach((p, a) => reel.forEach((q, b) => (next[a + b]! += p * q)));
      dist = next;
    }
    return dist;
  };

  const parts = { lines: lines(game.reels, 1), free: 0, hold: 0, tide: 0 };
  let freeChance = 0;
  let holdChance = 0;
  let tideChance = 0;
  const tidePrizes: Record<string, number> = {};
  if (game.free) {
    freeChance = counts(game.free.symbol).slice(game.free.min).reduce((a, b) => a + b, 0);
    parts.free = freeChance * game.free.spins * lines(game.free.reels, game.free.wildMultiplier);
  }
  if (game.hold) {
    const h = game.hold;
    const cells = game.rows * game.reels.length;
    const total = h.prizes.reduce((a, p) => a + p.weight, 0);
    const paying = h.prizes.reduce((a, p) => a + (p.x > 0 ? p.weight : 0), 0);
    const land = paying / total;
    const mean = h.prizes.reduce((a, p) => a + p.weight * p.x, 0) / paying;
    // more[k][left]: how many more prizes land with k held and `left` respins to go.
    const more = Array.from({ length: cells + 1 }, () => Array<number>(h.respins + 1).fill(0));
    for (let k = cells - 1; k >= 0; k--) {
      const empty = cells - k;
      for (let left = 1; left <= h.respins; left++) {
        let e = 0;
        let choose = 1;
        for (let n = 0; n <= empty; n++) {
          const p = choose * land ** n * (1 - land) ** (empty - n);
          e += p * (n === 0 ? more[k]![left - 1]! : n + more[k + n]![h.respins]!);
          choose = (choose * (empty - n)) / (n + 1);
        }
        more[k]![left] = e;
      }
    }
    counts(h.symbol).forEach((p, k) => {
      if (k < h.min) return;
      holdChance += p;
      parts.hold += p * mean * (k + more[k]![h.respins]!);
    });
  }
  if (game.tide) {
    const t = game.tide;
    const n = t.waves * game.rows * game.reels.length; // cells drawn, each on its own
    const total = t.prizes.reduce((a, p) => a + p.weight, 0);
    const mean = (kind: TidePrize["kind"]) => t.prizes.reduce((a, p) => a + (p.kind === kind ? p.weight * p.value : 0), 0) / total;
    const coins = t.prizes.reduce((a, p) => a + (p.kind === "coin" ? p.weight : 0), 0) / total;
    const coin = (mean("coin") * bet.multiplier) / bet.credits; // per cell, times the bet
    const pearl = mean("pearl");
    counts(t.symbol).forEach((p, k) => {
      if (k < t.min) return;
      tideChance += p;
      // E[(start + washed in) x (1 + pearls)] + fixed. A cell never holds both a coin and a pearl, so only pairs of
      // different cells multiply: n(n - 1) of them.
      parts.tide += p * (k * (coin / coins) * (1 + n * pearl) + n * coin + n * (n - 1) * coin * pearl + n * mean("fixed"));
    });
    for (const x of t.prizes) if (x.kind === "fixed" && x.weight > 0) tidePrizes[x.symbol] = tideChance * (1 - (1 - x.weight / total) ** n);
  }
  return { rtp: parts.lines + parts.free + parts.hold + parts.tide, parts, freeChance, holdChance, tideChance, tidePrizes };
}
