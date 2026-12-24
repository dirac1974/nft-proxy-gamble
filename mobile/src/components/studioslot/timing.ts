import type { SlotGame, SlotSpin, Strip } from "@/services/slotGameEngine";

// How a slot folder's game moves. Pure, so the rules about what may build tension can be tested.

export const FEEL = {
  firstStop: 900,
  stagger: 250,
  /** Extra time for a reel that can still complete a feature. */
  tense: 1100,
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
  if (opts.still) return { stops: Array(reels).fill(0), tense: Array(reels).fill(false), end: 60 };
  const share = opts.free ? FEEL.fast : 1;
  const goals = opts.free
    ? [] // free games start no other feature
    : game.features.flatMap((kind) => {
        const f = game[kind];
        return f ? [{ symbol: f.symbol, min: f.min, near: NEAR[kind] }] : [];
      });
  const tense = game.reels.map((_, reel) =>
    goals.some((g) => {
      if (reel === 0) return false;
      const need = g.min - grid.reduce((n, row) => n + row.slice(0, reel).filter((s) => s === g.symbol).length, 0);
      return need > 0 && need <= g.near && need <= game.reels.slice(reel).reduce((n, s) => n + most(s, g.symbol, game.rows), 0);
    }),
  );
  let at = 0;
  const stops = tense.map((t, reel) => (at += (reel === 0 ? FEEL.firstStop : FEEL.stagger) * share + (t ? FEEL.tense : 0)));
  return { stops, tense, end: at + FEEL.settle };
}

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
