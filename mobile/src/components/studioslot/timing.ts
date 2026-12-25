import type { SlotGame, SlotSpin, Strip } from "@/services/slotGameEngine";

// How a slot folder's game moves. Pure, so the rules about what may build tension can be tested.

export const FEEL = {
  firstStop: 900,
  stagger: 250,
  /** Extra time for a reel that can still complete a feature, and how much more each further one gets. */
  tense: 1100,
  tenser: 250,
  /** Symbols a second at full speed. A tense reel surges past that, then crawls into place. */
  speed: 19,
  surge: 1.35,
  crawl: 0.2,
  /** How far the reels lift, in symbols, before they run. */
  lift: 0.14,
  /** The reels run this share of a symbol too far, then settle. */
  overshoot: 0.09,
  settle: 140,
  /** From one spin to the next, however fast the player is. */
  minCycle: 2500,
  /** Free games run at this share of the normal time. */
  fast: 0.62,
} as const;

/** A coin feature starts with stacks of coins, so three short is still one reel away. */
const NEAR = { free: 1, hold: 3, tide: 3 } as const;

export interface SpinPlan {
  /** When each reel stops, in ms. */
  stops: number[];
  /** Reels that slow down because they can still complete a feature. */
  tense: boolean[];
  /** For a reel that lands a feature's symbol while the feature is still possible: how many there are by then. Otherwise 0. */
  hits: number[];
  /** The symbols the tense reels are waiting for. */
  chasing: string[];
  end: number;
}

/** The most of a symbol any stop of this reel can show. */
const most = (strip: Strip, symbol: string, rows: number): number =>
  strip.symbols.reduce((best, _s, i) => {
    if (!strip.weights[i]) return best;
    let n = 0;
    for (let row = 0; row < rows; row++) if (strip.symbols[(i + row) % strip.symbols.length] === symbol) n++;
    return Math.max(best, n);
  }, 0);

/** A reel is tense only while a feature is close and the reels still turning really can complete it. */
export function planSpin(game: SlotGame, grid: string[][], opts: { free?: boolean; still?: boolean } = {}): SpinPlan {
  const reels = game.reels.length;
  if (opts.still) return { stops: Array(reels).fill(0), tense: Array(reels).fill(false), hits: Array(reels).fill(0), chasing: [], end: 60 };
  const share = opts.free ? FEEL.fast : 1;
  const goals = opts.free
    ? [] // free games start no other feature
    : game.features.flatMap((kind) => {
        const f = game[kind];
        return f ? [{ symbol: f.symbol, min: f.min, near: NEAR[kind] }] : [];
      });
  /** Symbols of a goal on the reels before this one, and the most the others can still add. */
  const landed = (symbol: string, reel: number) => grid.reduce((n, row) => n + row.slice(0, reel).filter((s) => s === symbol).length, 0);
  const possible = (symbol: string, reel: number) => game.reels.slice(reel).reduce((n, s) => n + most(s, symbol, game.rows), 0);
  const chased = game.reels.map((_, reel) =>
    goals.filter((g) => {
      const need = g.min - landed(g.symbol, reel);
      return reel > 0 && need > 0 && need <= g.near && need <= possible(g.symbol, reel);
    }),
  );
  const tense = chased.map((g) => g.length > 0);
  const hits = game.reels.map((_, reel) =>
    Math.max(0, ...goals.map((g) => {
      const n = landed(g.symbol, reel + 1);
      return n > landed(g.symbol, reel) && g.min - n <= possible(g.symbol, reel + 1) ? n : 0;
    })),
  );
  let at = 0;
  let row = 0; // tense reels so far
  const stops = tense.map((t, reel) => (at += (reel === 0 ? FEEL.firstStop : FEEL.stagger) * share + (t ? FEEL.tense + FEEL.tenser * row++ : 0)));
  return { stops, tense, hits, chasing: [...new Set(chased.flat().map((g) => g.symbol))], end: at + FEEL.settle };
}

/** One stretch of a reel's run: up to `to` symbols travelled, in `ms`, its speed going evenly from `v0` to `v1`. */
export interface Leg {
  to: number;
  ms: number;
  v0: number;
  v1: number;
}
export interface ReelRun {
  legs: Leg[];
  /** Symbols that fly past over and over, how often, and how far the reel runs in all. */
  lap: number;
  laps: number;
  total: number;
}
/** Symbols just before the stop that are never part of a lap. A crawling reel shows them clearly. */
export const ROLL = 4;

/** How a reel gets to its stop: every reel runs at the same speed, and a tense one surges when its turn comes, then crawls in. */
export function reelRun(rows: number, stopAt: number, tenseFrom: number | null): ReelRun {
  const v = FEEL.speed / 1000;
  const start = Math.min(160, stopAt / 3);
  const parts: [ms: number, v0: number, v1: number][] = [[start, 0, v]];
  if (tenseFrom === null) parts.push([stopAt - start, v, v]);
  else {
    const slow = 700;
    parts.push([tenseFrom - start, v, v], [180, v, v * FEEL.surge], [stopAt - tenseFrom - 180 - slow, v * FEEL.surge, v * FEEL.surge], [slow, v * FEEL.surge, v * FEEL.crawl]);
  }
  const far = parts.reduce((n, [ms, a, b]) => n + (ms * (a + b)) / 2, 0);
  const goal = far - FEEL.lift - FEEL.overshoot;
  // Only a few pictures are drawn, so the distance has to be a whole number of laps. Take the closest one.
  let best = { lap: 4, laps: 0, total: Infinity };
  for (let lap = 4; lap <= 14; lap++) {
    const once = lap + ROLL + 2 * rows + 1;
    const laps = Math.max(0, Math.round((goal - once) / lap));
    const total = once + laps * lap;
    if (Math.abs(total - goal) < Math.abs(best.total - goal)) best = { lap, laps, total };
  }
  const k = (best.total + FEEL.lift + FEEL.overshoot) / far;
  let to: number = -FEEL.lift;
  return { ...best, legs: parts.map(([ms, a, b]) => ({ to: (to += (k * ms * (a + b)) / 2), ms, v0: a, v1: b })) };
}

/** Each time a win is shown, every symbol in it plays its picture strip once, all together. */
export const showMs = (anim: Record<string, { ms: number }>, symbols: string[]): number => Math.max(1200, ...symbols.map((s) => anim[`anim_sym_${s.toLowerCase()}`]?.ms ?? 0));

/** The chime for a feature's symbol climbs a whole tone with every one that lands. */
export const chimeRate = (n: number): number => 2 ** ((Math.min(n, 6) - 1) / 6);

/** How long a win counts up. A return of the bet or less is not made to look like a win. */
export function countMs(win: number, bet: number): number {
  const x = win / bet;
  if (x <= 1) return 300;
  if (x <= 5) return 1200;
  if (x <= 15) return 2400;
  return 3600;
}

export const bigWinTitle = (x: number): string => (x >= 60 ? "COLOSSAL WIN" : x >= 30 ? "HUGE WIN" : "BIG WIN");

export const spinSound = (spin: Pick<SlotSpin, "win">, bet: number) => (spin.win > bet * 5 ? "slot_win_medium" : spin.win > bet ? "slot_win_small" : "slot_returned") as "slot_win_medium" | "slot_win_small" | "slot_returned";
