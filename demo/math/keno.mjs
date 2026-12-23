// Keno and keno x4: own exact hypergeometric RTP, x4 game-cap effect, engine simulation, client agreement.
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { buildEngines, pool, prng, seedPair, chi2, chiZ, pct, flag, save, zCount } from "./lib.mjs";

const FAST = Number(process.env.FAST_DRAWS ?? 6e6), REAL_MS = Number(process.env.REAL_SECONDS ?? 20) * 1000;
const lf = [0]; for (let i = 1; i <= 80; i++) lf[i] = lf[i - 1] + Math.log(i);
// P(a given set of u spots is caught in a specific pattern with k caught) = C(80-u,20-k)/C(80,20), as an exact BigInt ratio.
const C = (n, k) => { if (k < 0 || k > n) return 0n; let r = 1n; for (let i = 1; i <= k; i++) r = (r * BigInt(n - k + i)) / BigInt(i); return r; };
const TOT = C(80, 20), frac = (a) => Number((a * 10n ** 30n) / TOT) / 1e30;
// First catch set and its mask lookup for generic multi-card evaluation
function quad(cards, bet, table) { // exact capped / uncapped return of a set of cards by enumerating catch patterns of their union
  const un = [...new Set(cards.flat())], u = un.length, masks = cards.map((c) => c.reduce((m, s) => m | (1 << un.indexOf(s)), 0)), pk = Array.from({ length: u + 1 }, (_, k) => frac(C(80 - u, 20 - k)));
  const pop = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; }; let cap = 0, raw = 0, cap2 = 0, hit = 0, pc = 0; const w = bet * cards.length;
  for (let m = 0; m < 1 << u; m++) { const p = pk[pop(m)]; let s = 0, y = 0, over = false; for (let i = 0; i < cards.length; i++) { const v = (bet * (table[cards[i].length][pop(m & masks[i])] ?? 0)) / 10; s += v; y += Math.min(v, 500000); if (v > 500000) over = true; } raw += p * s; cap += p * y; cap2 += p * y * y; if (s) hit += p; if (over) pc += p; }
  return { rtp: cap / w, uncapped: raw / w, sd: Math.sqrt(cap2 - cap * cap) / w, hit, pCap: pc };
}
if (!isMainThread) {
  const { id, url } = workerData, E = await import(url), R = prng(`keno${id}`), catches = Array.from({ length: 11 }, () => new Float64Array(11)), order = new Float64Array(20 * 81), out = {};
  for (let i = 0; i < FAST; i++) { // engine's own Fisher-Yates on an independent generator; fixed cards per spot count
    const d = E.kn.partialFisherYates(R.u32); const hit = new Uint8Array(81); for (let k = 0; k < 20; k++) hit[d[k]] = 1;
    for (let s = 1; s <= 10; s++) { let c = 0; const o = (s * (s - 1)) / 2; for (let k = 1; k <= s; k++) c += hit[o + k]; catches[s][c]++; } // disjoint cards 1..55
  }
  const real = Array.from({ length: 11 }, () => new Float64Array(11)), pay = { bad: 0, cBad: 0, paid: 0, wag: 0 }; let n = 0; const t0 = Date.now();
  while (Date.now() - t0 < REAL_MS) { const [ss, cs] = seedPair(`keno${id}`, n); const d = E.kn.drawNumbers(ss, cs, 0); n++;
    d.forEach((b, k) => order[k * 81 + b]++); const hit = new Uint8Array(81); d.forEach((b) => (hit[b] = 1)); for (let s = 1; s <= 10; s++) { let c = 0; const o = (s * (s - 1)) / 2; for (let k = 1; k <= s; k++) c += hit[o + k]; real[s][c]++; }
    const s = 1 + (n % 10), bet = [10, 20, 50][n % 3], card = Array.from({ length: s }, (_, k) => (s * (s - 1)) / 2 + 1 + k), r = E.kn.resolveKeno(d, [{ spots: card, bet }], "single"), c = card.filter((x) => hit[x]).length;
    const want = (bet * (E.kn.PAYTABLE_X10[s][c] ?? 0)) / 10; if (r.totalReturn !== want || r.results[0].catches !== c) pay.bad++; if (E.cKenoModel.payFor(s, c, bet) !== want) pay.cBad++;
    if (n % 5 === 0) { pay.ver = (pay.ver ?? 0) + 1; if (!E.cKeno.isKenoVerified(E.cKeno.verifyKenoDraw(ss, E.vp.hashServerSeed(ss), cs, 0, d))) pay.cBad++; } }
  parentPort.postMessage({ catches, real, order, n, pay });
} else {
  const t0 = Date.now(), { url, hashes } = await buildEngines(), E = await import(url), T = E.kn.PAYTABLE_X10;
  const exact = Array.from({ length: 10 }, (_, i) => { const s = i + 1; let num = 0n; const p = []; for (let c = 0; c <= s; c++) { const w = C(s, c) * C(80 - s, 20 - c); num += w * BigInt(T[s][c] ?? 0); p.push(frac(w)); } const rtp = frac(num) / 10, m2 = p.reduce((a, x, c) => a + x * ((T[s][c] ?? 0) / 10) ** 2, 0); return { spots: s, rtp, sd: Math.sqrt(m2 - rtp * rtp), hit: p.reduce((a, x, c) => a + (T[s][c] ? x : 0), 0), top: p[s], p, stated: E.kn.RTP_BY_SPOTS[s] / 100, client: E.cKenoModel.RTP_BY_SPOTS[s] / 100 }; });
  // bet sizes: integer payouts and same multiplier at every allowed bet; client table identical
  let bad = 0; for (let s = 1; s <= 10; s++) for (let c = 0; c <= s; c++) { if ((T[s][c] ?? 0) !== (E.cKenoModel.PAYTABLE_X10[s][c] ?? 0)) bad++; for (const b of [10, 20, 50]) if (!Number.isInteger((b * (T[s][c] ?? 0)) / 10)) bad++; }
  // x4 cap: 4 cards that share numbers can win together; the 500,000 game cap then trims.
  const range = (a, n) => Array.from({ length: n }, (_, i) => a + i), fam = [];
  for (let s = 6; s <= 10; s++) { fam.push([`${s}-spot, no overlap`, null, s]); if (s < 11) fam.push([`${s}-spot, four subsets of ${s + 1} numbers`, range(0, 4).map((o) => range(1, s + 1).filter((x) => x !== o + 1)), s]); fam.push([`${s}-spot, ${s - 1} shared + 1 own`, range(0, 4).map((o) => [...range(1, s - 1), 50 + o]), s]); }
  const caps = []; for (const [name, cards, s] of fam) for (const bet of [10, 20, 50]) { if (!cards) { if (bet === 50) caps.push({ name, bet, rtp: exact[s - 1].rtp, note: "cap needs two or more full hits on disjoint cards: negligible" }); continue; } caps.push({ name, bet, ...quad(cards, bet, T) }); }
  // random search for the worst overlap (union <= 12 numbers), mixed spot counts allowed
  const R = prng("cap-search"); let worst = null; for (let it = 0; it < 6000; it++) { const u = 8 + R.below(5), cards = []; let g = 0; while (cards.length < 4 && g++ < 60) { const s = 7 + R.below(4); if (s > u) continue; const p = range(1, u); for (let i = 0; i < s; i++) { const j = i + R.below(u - i); [p[i], p[j]] = [p[j], p[i]]; } const c = p.slice(0, s).sort((a, b) => a - b); if (!cards.some((x) => x.join() === c.join())) cards.push(c); } if (cards.length < 4) continue; const q = quad(cards, 50, T); const l = q.uncapped - q.rtp; if (!worst || l > worst.loss) worst = { loss: l, cards, ...q }; }
  const check = E.kn.resolveKeno(range(1, 20), range(0, 4).map((o) => ({ spots: range(1, 9).filter((x) => x !== o + 1), bet: 50 })), "quad");
  const capRepro = { cards: "four 8-spot subsets of 1..9, bet 50, draw 1..20", uncapped: 4 * 500000, engineReturn: check.totalReturn, capped: check.capped };
  const sims = await pool(fileURLToPath(import.meta.url), { url }), sum = (f) => sims.reduce((a, s) => a + f(s), 0), n = sum((s) => s.n), Nf = FAST * sims.length;
  const rows = exact.map((x) => { const s = x.spots; const mk = (k, N) => { const obs = x.p.map((_, c) => sum((w) => w[k][s][c])); let maxZ = 0; x.p.forEach((p, c) => { if (N * p >= 5) maxZ = Math.max(maxZ, Math.abs(zCount(obs[c], N, p))); }); const rtp = obs.reduce((a, o, c) => a + (o * (T[s][c] ?? 0)) / 10, 0) / N, se = x.sd / Math.sqrt(N); return { N, rtp, se, z: (rtp - x.rtp) / se, maxCatchZ: maxZ, topObs: obs[s], topExp: N * x.top }; }; return { ...x, fast: mk("catches", Nf), real: mk("real", n) }; });
  rows.forEach((r) => console.log(r.spots, "exact", pct(r.rtp, 5), "stated", pct(r.stated, 3), pct(r.client, 3), "hit", pct(r.hit, 2), "sd", r.sd.toFixed(2), "| fast", pct(r.fast.rtp), "se", pct(r.fast.se), "z", r.fast.z.toFixed(2), "maxcatchz", r.fast.maxCatchZ.toFixed(2), "| real z", r.real.z.toFixed(2), r.real.maxCatchZ.toFixed(2)));
  const pos = []; for (let k = 0; k < 20; k++) for (let b = 1; b <= 80; b++) pos.push(sum((s) => s.order[k * 81 + b])); const x2 = chi2(pos, pos.map(() => n / 80));
  const uni = { realDraws: n, chi: x2, df: 1580, z: chiZ(x2, 1580) };
  const eng = { payoutMismatches: sum((s) => s.pay.bad), clientMismatches: sum((s) => s.pay.cBad), clientVerified: sum((s) => s.pay.ver) };
  console.log("table/bet mismatches", bad, "ball x position", uni, eng, "\ncap", capRepro, "\nworst", JSON.stringify(worst)); caps.forEach((c) => c.uncapped && console.log(c.name, "bet", c.bet, "uncapped", pct(c.uncapped, 3), "actual", pct(c.rtp, 3), "sd", c.sd.toFixed(1)));
  console.log((Date.now() - t0) / 1000, "s"); save("keno", { hashes, tableOrBetMismatches: bad, rows, uniformity: uni, engine: eng, capRepro, caps, worstFound: worst });
}
