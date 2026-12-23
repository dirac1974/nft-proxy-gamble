// European roulette: exact enumeration of every legal bet, legality check over all number groups, simulation, client agreement.
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { buildEngines, pool, seedPair, chi2, chiZ, pct, flag, save, zCount } from "./lib.mjs";

const N = Number(process.env.SPINS ?? 4e6); // per worker
const REDS = "1 3 5 7 9 12 14 16 18 19 21 23 25 27 30 32 34 36".split(" ").map(Number);
// Legal groups, from the printed layout (12 rows of 3): own construction.
const L = []; const at = (r, c) => 3 * r + c + 1;
for (let n = 0; n <= 36; n++) L.push(["straight", [n]]);
for (let r = 0; r < 12; r++) for (let c = 0; c < 3; c++) { if (c < 2) L.push(["split", [at(r, c), at(r, c + 1)]]); if (r < 11) L.push(["split", [at(r, c), at(r + 1, c)]]); if (c < 2 && r < 11) L.push(["corner", [at(r, c), at(r, c + 1), at(r + 1, c), at(r + 1, c + 1)]]); }
for (let r = 0; r < 12; r++) { L.push(["street", [0, 1, 2].map((c) => at(r, c))]); if (r < 11) L.push(["line", [0, 1, 2, 3, 4, 5].map((c) => at(r, c))]); }
L.push(["split", [0, 1]], ["split", [0, 2]], ["split", [0, 3]], ["street", [0, 1, 2]], ["street", [0, 2, 3]], ["corner", [0, 1, 2, 3]]);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const OUT = [["red", REDS], ["black", range(1, 36).filter((n) => !REDS.includes(n))], ["odd", range(1, 36).filter((n) => n % 2)], ["even", range(1, 36).filter((n) => n % 2 === 0)], ["low", range(1, 18)], ["high", range(19, 36)]];
const SEL = [1, 2, 3].flatMap((v) => [["dozen", range(12 * v - 11, 12 * v), v], ["column", range(1, 36).filter((n) => n % 3 === v % 3), v]]);
const RATIO = { straight: 35, split: 17, street: 11, corner: 8, line: 5, dozen: 2, column: 2, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1 };

if (!isMainThread) {
  const { id, url } = workerData, E = await import(url), c = new Array(37).fill(0), pairs = new Array(37).fill(0); let cBad = 0, prev = 0;
  for (let i = 0; i < N; i++) { const [s, k] = [`${id}:${i}:srv`, `c${i}`]; const n = i % 40 ? E.rl.spinNumber(s, k, 0) : (() => { const [a, b] = seedPair(`rl${id}`, i), x = E.rl.spinNumber(a, b, 0); if (E.cFair.rouletteSpinNumber(a, b, 0) !== x) cBad++; return x; })(); c[n]++; pairs[(n - prev + 37) % 37]++; prev = n; }
  parentPort.postMessage({ c, pairs, cBad });
} else {
  const { url, hashes } = await buildEngines(), E = await import(url);
  const all = [...L.map(([type, numbers]) => ({ type, numbers, cover: numbers })), ...OUT.map(([type, cover]) => ({ type, cover })), ...SEL.map(([type, cover, value]) => ({ type, cover, value }))];
  let coverBad = 0; const byType = {};
  for (const b of all) for (const amount of [1, 7, 1000]) {
    let ret = 0; for (let n = 0; n <= 36; n++) { const p = E.rl.resolveSpin(n, [{ type: b.type, amount, numbers: b.numbers, value: b.value }]).totalReturn; if (p !== (b.cover.includes(n) ? amount * (RATIO[b.type] + 1) : 0)) coverBad++; ret += p; }
    const t = (byType[b.type] ??= { bets: 0, rtps: new Set(), hit: b.cover.length / 37 }); if (amount === 1) t.bets++; t.rtps.add(ret / amount + "/37");
    t.sd = Math.sqrt((b.cover.length / 37) * (RATIO[b.type] + 1) ** 2 - (36 / 37) ** 2);
  }
  // Every subset of size 2, 3, 4 and all sorted six-number groups: accepted iff on my list.
  const legal = new Set(L.map(([t, n]) => t + ":" + [...n].sort((a, b) => a - b))); let tested = 0, legalBad = 0;
  const test = (type, numbers) => { tested++; let ok = true; try { E.rl.betCoverage({ type, amount: 1, numbers }); } catch { ok = false; } if (ok !== legal.has(type + ":" + numbers)) legalBad++; };
  for (let a = 0; a < 37; a++) for (let b = a + 1; b < 37; b++) { test("split", [a, b]); for (let c = b + 1; c < 37; c++) { test("street", [a, b, c]); for (let d = c + 1; d < 37; d++) test("corner", [a, b, c, d]); } }
  for (let a = 0; a < 32; a++) for (let m = 0; m < 1 << 10; m++) { const s = [a]; for (let i = 0; i < 10; i++) if ((m >> i) & 1) s.push(a + 1 + i); if (s.length === 6 && s[5] < 37) test("line", s); }
  // Client mirror
  let cBad = 0; for (const b of all) { const spot = b.numbers ? { type: b.type, numbers: b.numbers } : { type: b.type, value: b.value }; if ([...E.cRl.coverage(spot)].sort((x, y) => x - y).join() !== [...b.cover].sort((x, y) => x - y).join()) cBad++; if (E.cRl.PAYOUT_RATIOS[b.type] !== RATIO[b.type]) cBad++; }
  let tapBad = 0; for (let n = 1; n <= 36; n++) for (const h of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const s = E.cRl.cellHitSpot(n, h, v); if (s.numbers && !legal.has(s.type + ":" + s.numbers)) tapBad++; }
  const sims = await pool(fileURLToPath(import.meta.url), { url }, Number(process.env.MATH_WORKERS ?? 5)), T = sims.length * N, c = sims[0].c.map((_, i) => sims.reduce((a, s) => a + s.c[i], 0)), pr = sims[0].pairs.map((_, i) => sims.reduce((a, s) => a + s.pairs[i], 0));
  const flat = c.map(() => T / 37), x = chi2(c, flat), x2 = chi2(pr, flat);
  const sim = Object.entries(byType).map(([t, v]) => { const mine = all.filter((b) => b.type === t); let ret = 0; for (const b of mine) for (const n of b.cover) ret += c[n] * (RATIO[t] + 1); const b0 = mine[0], wins = b0.cover.reduce((a, n) => a + c[n], 0), rtp = (wins * (RATIO[t] + 1)) / T, se = v.sd / Math.sqrt(T); return { type: t, bets: v.bets, exact: [...v.rtps], hit: v.hit, sd: v.sd, firstBetSimRtp: rtp, se, z: (rtp - 36 / 37) / se, meanAllBetsRtp: ret / T / mine.length }; });
  sim.forEach((s) => console.log(s.type, s.bets, s.exact.join(), "hit", pct(s.hit, 2), "sd", s.sd.toFixed(3), "sim", pct(s.firstBetSimRtp), "se", pct(s.se), "z", s.z.toFixed(2)));
  const r = { hashes, legalBets: all.length, coverOrPayoutMismatches: coverBad, groupsTested: tested, legalityMismatches: legalBad, clientMismatches: cBad, clientTapIllegalBets: tapBad, spins: T, chi: x, chiZ: chiZ(x, 36), serialChiZ: chiZ(x2, 36), worstPocketZ: Math.max(...c.map((k) => Math.abs(zCount(k, T, 1 / 37)))), clientSpinBad: sims.reduce((a, s) => a + s.cBad, 0), clientSpinsChecked: T / 40, sim };
  const { sim: _s, hashes: _h, ...show } = r; console.log(show); save("roulette", r);
}
