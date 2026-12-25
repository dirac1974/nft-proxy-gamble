// Exact returns with perfect play. Nothing here is simulated: every deal, every hold and every draw is counted.
// Used by `npm run poker -- returns` in demo/ and by the tests; the server only reads the results (returns.ts).
import type { PokerGame, PokerTable } from "./catalogue.js";
import { MAX_COINS, TIMES, TIMES_ONE_IN, carryFor, classify, payPerCoin, rowFor } from "./engine.js";

export interface TableMath {
  /** Return per coin bet, with perfect play. */
  rtp: number;
  /** Standard deviation of one hand, in bets. */
  sd: number;
  /** Chance of each pay row. */
  chance: number[];
}

// How many draws from hold H (discarding D) end in each row: count the five-card hands that contain H and none of D.
// With N(S) = hands containing S, that is the sum over subsets T of D of (-1)^|T| N(H + T).
const BIT = Array.from({ length: 32 }, (_, m) => [0, 1, 2, 3, 4].filter((i) => m & (1 << i)));
const choose: number[][] = Array.from({ length: 55 }, (_, n) => Array.from({ length: 6 }, (_, k) => { let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r; }));

export interface Deals {
  game: PokerGame;
  /** Rows, plus one for no win. */
  kinds: number;
  /** One deal of every set that is the same with the suits renamed, and how many it stands for. */
  weight: Uint8Array;
  /** Per deal and subset of its cards: where that subset is in `inHands`, or for all five the row itself. */
  at: Int32Array;
  /** Per subset size and subset: number of hands of each kind that contain it. */
  inHands: Int32Array[];
  total: number;
}

export function countDeals(game: PokerGame): Deals {
  const n = game.deck, kinds = game.rows.length + 1;
  const inHands = [0, 1, 2, 3, 4].map((k) => new Int32Array(choose[n]![k]! * kinds));
  const weights: number[] = [];
  let at = new Int32Array(32 * 200_000), deals = 0;
  const hand = [0, 0, 0, 0, 0], where = new Int32Array(32), suits = [0, 0, 0, 0];
  for (hand[4] = 4; hand[4] < n; hand[4]++) for (hand[3] = 3; hand[3] < hand[4]; hand[3]++) for (hand[2] = 2; hand[2] < hand[3]; hand[2]++)
    for (hand[1] = 1; hand[1] < hand[2]; hand[1]++) for (hand[0] = 0; hand[0] < hand[1]; hand[0]++) {
      const row = rowFor(game, classify(hand, game.deuces));
      const kind = row < 0 ? kinds - 1 : row;
      for (let m = 0; m < 31; m++) {
        const bits = BIT[m]!;
        let i = 0;
        for (let k = 0; k < bits.length; k++) i += choose[hand[bits[k]!]!]![k + 1]!;
        where[m] = i * kinds;
        inHands[bits.length]![i * kinds + kind]!++;
      }
      where[31] = kind;
      suits.fill(0);
      for (const c of hand) if (c < 52) suits[(c / 13) | 0]! |= 1 << c % 13;
      if (suits[0]! < suits[1]! || suits[1]! < suits[2]! || suits[2]! < suits[3]!) continue;
      let same = 1, perms = 24;
      for (let s = 1; s < 4; s++) { same = suits[s] === suits[s - 1] ? same + 1 : 1; perms /= same; }
      weights.push(perms);
      if ((deals + 1) * 32 > at.length) { const more = new Int32Array(at.length * 2); more.set(at); at = more; }
      at.set(where, deals * 32);
      deals++;
    }
  return { game, kinds, weight: Uint8Array.from(weights), at: at.subarray(0, deals * 32), inHands, total: choose[n]![5]! };
}

/** The expected value of `value` (one number per kind) for each deal and each of the 32 holds. */
function holdValues(d: Deals, value: readonly number[], out = new Float64Array(d.weight.length * 32)): Float64Array {
  const sums = d.inHands.map((counts) => {
    const s = new Float64Array(counts.length / d.kinds);
    for (let i = 0; i < s.length; i++) { let v = 0; for (let k = 0; k < d.kinds; k++) v += counts[i * d.kinds + k]! * value[k]!; s[i] = v; }
    return s;
  });
  const size = BIT.map((b) => b.length), ways = size.map((k) => choose[d.game.deck - 5]![5 - k]!);
  const f = new Float64Array(32);
  for (let h = 0; h < d.weight.length; h++) {
    for (let m = 0; m < 31; m++) f[m] = sums[size[m]!]![d.at[h * 32 + m]! / d.kinds]!;
    f[31] = value[d.at[h * 32 + 31]!]!;
    for (let b = 1; b < 32; b <<= 1) for (let m = 0; m < 32; m++) if (!(m & b)) f[m]! -= f[m | b]!;
    for (let m = 0; m < 32; m++) out[h * 32 + m] = f[m]! / ways[m]!;
  }
  return out;
}

/** Chance of each kind after holding `hold` in deal `h`. */
function kindsAfter(d: Deals, h: number, hold: number, out: Float64Array): void {
  out.fill(0);
  const open = 31 & ~hold;
  for (let t = open; ; t = (t - 1) & open) {
    const m = hold | t, sign = BIT[t]!.length % 2 ? -1 : 1, i = d.at[h * 32 + m]!;
    if (m === 31) out[i]! += sign;
    else { const counts = d.inHands[BIT[m]!.length]!; for (let k = 0; k < d.kinds; k++) out[k]! += sign * counts[i + k]!; }
    if (t === 0) break;
  }
  const ways = choose[d.game.deck - 5]![BIT[open]!.length]!;
  for (let k = 0; k < d.kinds; k++) out[k]! /= ways;
}

const paysOf = (d: Deals, table: PokerTable, coins: number) => [...d.game.rows.map((_, r) => payPerCoin(d.game, table, r, coins)), 0];

export function tableMath(d: Deals, table: PokerTable, coins = MAX_COINS): TableMath {
  const pays = paysOf(d, table, coins), ev = holdValues(d, pays);
  const chance = new Array<number>(d.kinds).fill(0), after = new Float64Array(d.kinds);
  for (let h = 0; h < d.weight.length; h++) {
    let best = 0;
    for (let m = 1; m < 32; m++) if (ev[h * 32 + m]! > ev[h * 32 + best]! + 1e-12) best = m;
    kindsAfter(d, h, best, after);
    for (let k = 0; k < d.kinds; k++) chance[k]! += (d.weight[h]! * after[k]!) / d.total;
  }
  const rtp = pays.reduce((a, p, k) => a + p * chance[k]!, 0);
  return { rtp, sd: Math.sqrt(pays.reduce((a, p, k) => a + p * p * chance[k]!, 0) - rtp * rtp), chance: chance.slice(0, -1) };
}

/** Lucky Times costs six coins for five. The multiplier does not depend on the hand, so perfect play is the same. */
export const timesReturn = (rtp: number): number =>
  (rtp * (1 + (TIMES.reduce((a, t) => a + t.times * t.weight, 0) / 100 - 1) / TIMES_ONE_IN) * 5) / 6;

// Carry X. The state is the sum S of the multipliers on the lines, and it settles into a steady pattern. A hold is judged by
// S x (what it pays) + (what the multipliers it leaves are worth later). For a fixed way of judging, the pattern and the
// return are exact: the chance of every next S is worked out for each deal with a discrete Fourier transform.
export function carryReturn(d: Deals, table: PokerTable, lines: number): number {
  const top = 12 * lines, size = top + 1;
  const pay = holdValues(d, paysOf(d, table, MAX_COINS));
  const award = [...d.game.rows.map((_, r) => carryFor(d.game, r, lines)), 1];
  const left = holdValues(d, award);
  const kindsOf = [...new Set(award)].sort((a, b) => a - b), slot = award.map((a) => kindsOf.indexOf(a));
  const half = size >> 1;
  const cos = kindsOf.map((a) => Float64Array.from({ length: half + 1 }, (_, f) => Math.cos((2 * Math.PI * a * f) / size)));
  const sin = kindsOf.map((a) => Float64Array.from({ length: half + 1 }, (_, f) => Math.sin((2 * Math.PI * a * f) / size)));
  // What to do changes slowly with S, so it is worked out at some sums and interpolated between them.
  const grid = [...new Set([1, 1.3, 1.7, 2.1, 2.6, 3.2, 4, 5.5, 8, 12].map((x) => Math.round(x * lines)))];

  let worth = 1, gain = 0;
  for (let pass = 0; pass < 3; pass++) {
    const at = grid.map((S) => {
      const re = new Float64Array(half + 1), im = new Float64Array(half + 1), after = new Float64Array(d.kinds), p = new Float64Array(kindsOf.length);
      let paid = 0;
      // Deals with the same spread of multipliers are transformed once.
      const spreads = new Map<string, { w: number; p: Float64Array }>();
      for (let h = 0; h < d.weight.length; h++) {
        let best = 0, top_ = -1;
        for (let m = 0; m < 32; m++) { const v = S * pay[h * 32 + m]! + worth * lines * left[h * 32 + m]!; if (v > top_ + 1e-12) { top_ = v; best = m; } }
        paid += d.weight[h]! * pay[h * 32 + best]!;
        kindsAfter(d, h, best, after);
        p.fill(0);
        for (let k = 0; k < d.kinds; k++) p[slot[k]!]! += after[k]!;
        const key = p.join();
        const seen = spreads.get(key);
        if (seen) seen.w += d.weight[h]!; else spreads.set(key, { w: d.weight[h]!, p: p.slice() });
      }
      for (const { w, p: q } of spreads.values()) for (let f = 0; f <= half; f++) {
        let a = 0, b = 0;
        for (let k = 0; k < q.length; k++) { a += q[k]! * cos[k]![f]!; b += q[k]! * sin[k]![f]!; }
        let x = 1, y = 0;
        for (let e = lines; e; e >>= 1) { if (e & 1) [x, y] = [x * a - y * b, x * b + y * a]; [a, b] = [a * a - b * b, 2 * a * b]; }
        re[f]! += w * x; im[f]! += w * y;
      }
      const next = Float64Array.from({ length: size }, (_, s) => {
        let v = re[0]!;
        for (let f = 1; f <= half; f++) v += (f * 2 === size ? 1 : 2) * (re[f]! * Math.cos((2 * Math.PI * s * f) / size) + im[f]! * Math.sin((2 * Math.PI * s * f) / size));
        return Math.max(0, v / size / d.total);
      });
      return { paid: paid / d.total, next };
    });
    const mix = Array.from({ length: size }, (_, S) => {
      const s = Math.max(S, lines), hi = Math.max(1, grid.findIndex((g) => g >= s)), lo = hi - 1, x = (s - grid[lo]!) / (grid[hi]! - grid[lo]!);
      return { paid: at[lo]!.paid * (1 - x) + at[hi]!.paid * x, next: at[lo]!.next.map((v, i) => v * (1 - x) + at[hi]!.next[i]! * x) };
    });
    // The long-run share of each S, then how much better off a round is that starts from S.
    let share = new Float64Array(size); share[lines] = 1;
    for (let i = 0; i < 60; i++) { const to = new Float64Array(size); for (let s = 0; s < size; s++) if (share[s]) for (let t = 0; t < size; t++) to[t]! += share[s]! * mix[s]!.next[t]!; share = to; }
    const earns = mix.map((m, S) => S * m.paid);
    gain = earns.reduce((a, e, s) => a + e * share[s]!, 0);
    let better = new Float64Array(size);
    for (let i = 0; i < 60; i++) better = Float64Array.from(earns, (e, s) => e - gain + mix[s]!.next.reduce((a, v, t) => a + v * better[t]!, 0));
    const mean = Math.round(share.reduce((a, v, s) => a + v * s, 0));
    worth = (better[mean + lines]! - better[mean - Math.floor(lines / 2)]!) / (lines + Math.floor(lines / 2));
  }
  return gain / lines / 2; // ten coins a line, five of them for the feature
}
