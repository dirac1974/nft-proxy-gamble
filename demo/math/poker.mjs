// Video poker: exact optimal-strategy RTP over all 2,598,960 deals (own evaluator, no engine maths),
// exhaustive evaluator comparison, then simulation of the shipped engine.
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { buildEngines, pool, prng, seedPair, comb, zCount, flag, pct, save, chi2, chiZ } from "./lib.mjs";

const N5 = 2598960;
const SECS_FAST = Number(process.env.FAST_HANDS ?? 40e6); // per worker per variant
const SECS_REAL = Number(process.env.REAL_SECONDS ?? 45) * 1000;
// REAL_LABEL=<x>: only an extra, independent sample of the real seed path (used to follow up a borderline z).
const LABEL = process.env.REAL_LABEL ?? "";

// Binomials for colex ranking
const B = [0, 1, 2, 3, 4, 5].map((k) => Int32Array.from({ length: 53 }, (_, n) => comb(n, k)));
const id5 = (a, b, c, d, e) => a + B[2][b] + B[3][c] + B[4][d] + B[5][e]; // a<b<c<d<e

const V = {
  "jacks-or-better": {
    cats: ["LOSE", "JACKS_OR_BETTER", "TWO_PAIR", "THREE_OF_A_KIND", "STRAIGHT", "FLUSH", "FULL_HOUSE", "FOUR_OF_A_KIND", "STRAIGHT_FLUSH", "ROYAL_FLUSH"],
    pay: [0, 1, 2, 3, 4, 6, 9, 25, 50, 250], stated: 0.9954,
  },
  "bonus-poker": {
    cats: ["LOSE", "JACKS_OR_BETTER", "TWO_PAIR", "THREE_OF_A_KIND", "STRAIGHT", "FLUSH", "FULL_HOUSE", "FOUR_5_K", "FOUR_2_3_4", "FOUR_ACES", "STRAIGHT_FLUSH", "ROYAL_FLUSH"],
    pay: [0, 1, 2, 3, 4, 5, 8, 25, 40, 80, 50, 250], stated: 0.9917,
  },
  "deuces-wild": {
    cats: ["LOSE", "THREE_OF_A_KIND", "STRAIGHT", "FLUSH", "FULL_HOUSE", "FOUR_OF_A_KIND", "STRAIGHT_FLUSH", "FIVE_OF_A_KIND", "WILD_ROYAL", "FOUR_DEUCES", "NATURAL_ROYAL"],
    pay: [0, 1, 2, 3, 4, 4, 10, 16, 25, 200, 250], stated: 0.9973,
  },
};
const VN = Object.keys(V);

// Own evaluator, written from the rules in docs/GAME_RULES.md. rank 0=2 .. 12=A.
const cnt = new Uint8Array(13);
function evalOwn(h, v) {
  cnt.fill(0);
  let flush = true, deuces = 0;
  for (let i = 0; i < 5; i++) { cnt[h[i] % 13]++; }
  if (v === 2) {
    deuces = cnt[0];
    if (deuces === 4) return 9;
    let suit = -1, lo = 99, hi = -1, max = 0, pairs = 0, distinct = 0, loA = 99, hiA = -1;
    for (let i = 0; i < 5; i++) { if (h[i] % 13 === 0) continue; const s = (h[i] / 13) | 0; if (suit < 0) suit = s; else if (s !== suit) flush = false; }
    for (let r = 1; r < 13; r++) if (cnt[r]) {
      distinct++; if (cnt[r] > max) max = cnt[r]; if (cnt[r] === 2) pairs++;
      if (r < lo) lo = r; if (r > hi) hi = r;
      const q = r === 12 ? -1 : r; if (q < loA) loA = q; if (q > hiA) hiA = q;
    }
    const noDup = max === 1;
    const straight = noDup && distinct + deuces === 5 && (hi - lo <= 4 || (loA >= -1 && hiA - loA <= 4 && hiA <= 3));
    // with zero deuces a wheel needs a 2, which is itself wild, so A-3-4-5 straights always use a deuce
    if (flush && noDup && lo >= 8) return deuces ? 8 : 10;
    if (max + deuces === 5) return 7;
    if (flush && straight) return 6;
    if (max + deuces === 4) return 5;
    if ((deuces === 0 && max === 3 && pairs === 1) || (deuces === 1 && pairs === 2)) return 4;
    if (flush) return 3;
    if (straight) return 2;
    if (max + deuces === 3) return 1;
    return 0;
  }
  const s0 = (h[0] / 13) | 0;
  for (let i = 1; i < 5; i++) if (((h[i] / 13) | 0) !== s0) { flush = false; break; }
  let quad = -1, trip = -1, pairs = 0, hiPair = false, lo = 99, hi = -1, distinct = 0;
  for (let r = 0; r < 13; r++) if (cnt[r]) {
    distinct++; if (r < lo) lo = r; hi = r;
    if (cnt[r] === 4) quad = r; else if (cnt[r] === 3) trip = r; else if (cnt[r] === 2) { pairs++; if (r >= 9) hiPair = true; }
  }
  const straight = distinct === 5 && (hi - lo === 4 || (cnt[12] && cnt[0] && cnt[1] && cnt[2] && cnt[3]));
  const J = v === 0;
  if (flush && straight) return lo === 8 ? (J ? 9 : 11) : J ? 8 : 10;
  if (quad >= 0) return J ? 7 : quad === 12 ? 9 : quad <= 2 ? 8 : 7;
  if (trip >= 0 && pairs) return 6;
  if (flush) return 5;
  if (straight) return 4;
  if (trip >= 0) return 3;
  if (pairs === 2) return 2;
  if (pairs === 1 && hiPair) return 1;
  return 0;
}

function forAll(from, to, fn) { // by highest card, colex order
  const h = [0, 0, 0, 0, 0];
  for (let e = from; e < to; e++) for (let d = 3; d < e; d++) for (let c = 2; c < d; c++) for (let b = 1; b < c; b++) for (let a = 0; a < b; a++) {
    h[0] = a; h[1] = b; h[2] = c; h[3] = d; h[4] = e; fn(h, id5(a, b, c, d, e));
  }
}

const PERMS = (() => { const o = []; const go = (p, r) => { if (!r.length) o.push(p); r.forEach((x, i) => go([...p, x], r.filter((_, k) => k !== i))); }; go([], [0, 1, 2, 3]); return o; })();
function canonicalId(h) {
  let best = 1e9; const t = [0, 0, 0, 0, 0];
  for (const p of PERMS) {
    for (let i = 0; i < 5; i++) t[i] = p[(h[i] / 13) | 0] * 13 + (h[i] % 13);
    t.sort((x, y) => x - y);
    const k = id5(t[0], t[1], t[2], t[3], t[4]); if (k < best) best = k;
  }
  return best;
}

if (!isMainThread) {
  const { job, id, workers, url, shared } = workerData;
  if (job === "tables") { // cat5 for one variant + subset histograms
    const v = id, nc = V[VN[v]].cats.length;
    const cat = new Uint8Array(shared.cat[v]);
    const T = shared.T[v].map((s) => new Int32Array(s));
    forAll(4, 52, (h, k) => {
      const c = evalOwn(h, v); cat[k] = c;
      const [a, b, x, d, e] = h;
      T[0][c]++;
      for (let i = 0; i < 5; i++) T[1][h[i] * nc + c]++;
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 5; j++) T[2][(h[i] + B[2][h[j]]) * nc + c]++;
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 4; j++) for (let m = j + 1; m < 5; m++) T[3][(h[i] + B[2][h[j]] + B[3][h[m]]) * nc + c]++;
      T[4][(a + B[2][b] + B[3][x] + B[4][d]) * nc + c]++; T[4][(a + B[2][b] + B[3][x] + B[4][e]) * nc + c]++;
      T[4][(a + B[2][b] + B[3][d] + B[4][e]) * nc + c]++; T[4][(a + B[2][x] + B[3][d] + B[4][e]) * nc + c]++; T[4][(b + B[2][x] + B[3][d] + B[4][e]) * nc + c]++;
    });
    parentPort.postMessage(1);
  }
  if (job === "solve") {
    const out = {};
    // split by highest card into roughly equal work
    const cut = Array.from({ length: workers + 1 }, (_, i) => { let e = 4; while (e < 52 && B[5][e] < (N5 * i) / workers) e++; return i === workers ? 52 : i === 0 ? 4 : e; });
    VN.forEach((name, v) => {
      const { cats, pay } = V[name], nc = cats.length, cat = new Uint8Array(shared.cat[v]), T = shared.T[v].map((s) => new Int32Array(s));
      const den = [1533939, 178365, 16215, 1081, 47, 1];
      const f = Array.from({ length: 32 }, () => new Float64Array(nc));
      const res = [250, 800].map(() => new Float64Array(nc)); // probability mass (sum over deals of category prob)
      const holdHist = [250, 800].map(() => new Float64Array(6));
      const ev2 = [0, 0];
      const holdArr = shared.hold[v].map((s) => new Uint8Array(s));
      const pays = [250, 800].map((r) => { const p = pay.slice(); p[nc - 1] = r; return p; });
      const pop = Array.from({ length: 32 }, (_, m) => { let c = 0; for (let i = 0; i < 5; i++) c += (m >> i) & 1; return c; });
      const pos = Array.from({ length: 32 }, (_, m) => [0, 1, 2, 3, 4].filter((i) => (m >> i) & 1));
      forAll(cut[id], cut[id + 1], (h, k) => {
        for (let m = 0; m < 31; m++) {
          const p = pos[m]; let ix = 0; for (let i = 0; i < p.length; i++) ix += B[i + 1][h[p[i]]];
          const t = T[p.length], o = ix * nc, g = f[m]; for (let c = 0; c < nc; c++) g[c] = t[o + c];
        }
        f[31].fill(0); f[31][cat[k]] = 1;
        for (let b = 1; b < 32; b <<= 1) for (let m = 0; m < 32; m++) if (!(m & b)) { const g = f[m], s = f[m | b]; for (let c = 0; c < nc; c++) g[c] -= s[c]; }
        for (let q = 0; q < 2; q++) {
          let best = -1, bm = 0; const P = pays[q];
          for (let m = 31; m >= 0; m--) { let s = 0; const g = f[m]; for (let c = 1; c < nc; c++) s += g[c] * P[c]; s /= den[pop[m]]; if (s > best + 1e-12) { best = s; bm = m; } }
          const g = f[bm], D = den[pop[bm]]; for (let c = 0; c < nc; c++) res[q][c] += g[c] / D;
          holdArr[q][k] = bm; holdHist[q][pop[bm]]++;
        }
      });
      out[name] = { res: res.map((r) => [...r]), holdHist: holdHist.map((r) => [...r]) };
    });
    parentPort.postMessage(out);
  }
  if (job === "evaluators") { // engine and client evaluators vs own, all hands
    const E = await import(url);
    const cut = (i) => { if (i === 0) return 4; if (i === workers) return 52; let e = 4; while (B[5][e] < (N5 * i) / workers) e++; return e; };
    const idx = VN.map((n) => new Map(V[n].cats.map((c, i) => [c, i])));
    const cat = VN.map((_, v) => new Uint8Array(shared.cat[v]));
    const eng = VN.map((_, v) => new Uint8Array(shared.eng[v]));
    const bad = { vp: 0, pvJob: 0, bonus: 0, cJob: 0, cBonus: 0, deuces: 0, cDeuces: 0 }; let ex = [];
    const note = (k, h, got, want) => { bad[k]++; if (ex.length < 5) ex.push({ k, h: [...h], got, want }); };
    const canon = new Map(); let nCanon = 0;
    forAll(cut(id), cut(id + 1), (h, k) => {
      const w0 = cat[0][k], w1 = cat[1][k], w2 = cat[2][k];
      let g = idx[0].get(E.vp.evaluateHand(h)); eng[0][k] = g; if (g !== w0) note("vp", h, g, w0);
      g = idx[0].get(E.pv.evaluateJacksOrBetter(h)); if (g !== w0) note("pvJob", h, g, w0);
      g = idx[1].get(E.pv.evaluateBonusPoker(h)); eng[1][k] = g; if (g !== w1) note("bonus", h, g, w1);
      g = idx[0].get(E.cHand.evaluateHand(h, "jacks-or-better")); if (g !== w0) note("cJob", h, g, w0);
      g = idx[1].get(E.cHand.evaluateHand(h, "bonus-poker")); if (g !== w1) note("cBonus", h, g, w1);
      const d = h.reduce((a, c) => a + (c % 13 === 0), 0);
      let gs, gc;
      if (d < 1) { gs = idx[2].get(E.pv.evaluateDeucesWild(h)); gc = idx[2].get(E.cHand.evaluateHand(h, "deuces-wild")); }
      else { // the engine tries up to 52^3 substitutions, so evaluate one hand per suit class
        const ck = canonicalId(h); let r = canon.get(ck);
        if (!r) { r = [idx[2].get(E.pv.evaluateDeucesWild(h)), idx[2].get(E.cHand.evaluateHand(h, "deuces-wild"))]; canon.set(ck, r); nCanon++; }
        [gs, gc] = r;
      }
      eng[2][k] = gs; if (gs !== w2) note("deuces", h, gs, w2); if (gc !== w2) note("cDeuces", h, gc, w2);
    });
    // Suit symmetry of the engine: re-evaluate random non-representative wild hands directly.
    const R = prng(`sym${id}`); let sym = 0, symBad = 0;
    while (sym < 1500) {
      const d = Array.from({ length: 52 }, (_, i) => i); for (let i = 0; i < 5; i++) { const j = i + R.below(52 - i); [d[i], d[j]] = [d[j], d[i]]; }
      const h = d.slice(0, 5); if (sym % 3) h[0] = 13 * R.below(4); if (new Set(h).size < 5 || !h.some((c) => c % 13 === 0)) continue;
      sym++; const s = [...h].sort((a, b) => a - b);
      if (idx[2].get(E.pv.evaluateDeucesWild(h)) !== cat[2][id5(...s)]) symBad++;
    }
    let ms = 0; { const t = performance.now(); for (let i = 0; i < 5; i++) E.pv.evaluateDeucesWild([0, 13, 26, 16 + i, 45]); ms = (performance.now() - t) / 5; }
    parentPort.postMessage({ bad, ex, nCanon, sym, symBad, ms3: ms });
  }
  if (job === "sim") {
    const E = await import(url); const out = { fast: {}, real: {}, deckPos: null, realN: 0 };
    const calc = (n, c, bet) => n === "jacks-or-better" ? E.vp.calcPayout(V[n].cats[c], bet) : E.pv.calcVariantPayout(n, V[n].cats[c], bet);
    const s = new Uint8Array(5), t = new Uint8Array(5);
    const sort5 = (a) => { for (let i = 1; i < 5; i++) { const x = a[i]; let j = i - 1; while (j >= 0 && a[j] > x) { a[j + 1] = a[j]; j--; } a[j + 1] = x; } };
    if (!LABEL) VN.forEach((n, v) => { // fast decks, engine evaluator table + engine payout
      const hold = new Uint8Array(shared.hold[v][1]), eng = new Uint8Array(shared.eng[v]);
      const R = prng(`poker:${n}:${id}`), d = Uint8Array.from({ length: 52 }, (_, i) => i), c = new Float64Array(V[n].cats.length);
      const nx = R.u32;
      for (let it = 0; it < SECS_FAST; it++) {
        for (let i = 0; i < 10; i++) { const m = 52 - i, lim = 4294967296 - (4294967296 % m); let r = nx(); while (r >= lim) r = nx(); const j = i + (r % m), x = d[i]; d[i] = d[j]; d[j] = x; }
        for (let i = 0; i < 5; i++) s[i] = d[i]; sort5(s);
        const m = hold[s[0] + B[2][s[1]] + B[3][s[2]] + B[4][s[3]] + B[5][s[4]]];
        let q = 5; for (let i = 0; i < 5; i++) t[i] = (m >> i) & 1 ? s[i] : d[q++]; sort5(t);
        c[eng[t[0] + B[2][t[1]] + B[3][t[2]] + B[4][t[3]] + B[5][t[4]]]]++;
      }
      out.fast[n] = { n: SECS_FAST, c: [...c], pay5: V[n].cats.map((_, i) => calc(n, i, 5) / 5) };
    });
    // full production path: seeds -> createHandRecord -> resolve*
    const pos = new Float64Array(10 * 52); VN.forEach((n) => (out.real[n] = { c: new Array(V[n].cats.length).fill(0), paid: 0, clientBad: 0 }));
    const t0 = Date.now(); let k = 0;
    while (Date.now() - t0 < SECS_REAL) {
      const [ss, cs] = seedPair(`poker-real${LABEL}:${id}`, k); const hand = E.vp.createHandRecord(0, ss, cs); k++;
      for (let i = 0; i < 10; i++) pos[i * 52 + hand.deck[i]]++;
      const o = [0, 1, 2, 3, 4].sort((a, b) => hand.deck[a] - hand.deck[b]); const ix = id5(...o.map((i) => hand.deck[i]));
      VN.forEach((n, v) => {
        const m = new Uint8Array(shared.hold[v][1])[ix]; const holds = [false, false, false, false, false]; o.forEach((p, i) => { holds[p] = !!((m >> i) & 1); });
        const r = v === 0 ? E.vp.resolveHand(hand, holds, 5) : E.pv.resolveVariantHand(hand.deck, holds, 5, n);
        out.real[n].c[V[n].cats.indexOf(r.rank)]++; out.real[n].paid += r.payout / 5;
        if (v === 0 && k % 20 === 0) { const ver = E.cFair.verifyHand(ss, E.vp.hashServerSeed(ss), cs, 0, hand.deck.slice(0, 5), r.drawnCards, holds); out.verified = (out.verified ?? 0) + 1; if (!ver.seedHashMatches || !ver.deckMatches) out.real[n].clientBad++; }
      });
    }
    out.realN = k; out.deckPos = [...pos]; parentPort.postMessage(out);
  }
} else {
  const t0 = Date.now(); const { url, hashes } = await buildEngines(); const me = fileURLToPath(import.meta.url);
  const sab = (n) => new SharedArrayBuffer(n);
  const shared = {
    cat: VN.map(() => sab(N5)), eng: VN.map(() => sab(N5)), hold: VN.map(() => [sab(N5), sab(N5)]),
    T: VN.map((n) => [1, 52, 1326, 22100, 270725].map((x) => sab(4 * x * V[n].cats.length))),
  };
  await pool(me, { job: "tables", shared }, 3);
  const solved = await pool(me, { job: "solve", shared });
  const report = { hashes, exact: {}, sim: {}, evaluators: {} };
  for (const n of VN) {
    const { cats, pay } = V[n];
    report.exact[n] = [250, 800].map((roy, q) => {
      const p = cats.map((_, c) => solved.reduce((a, s) => a + s[n].res[q][c], 0) / N5); const P = pay.slice(); P[P.length - 1] = roy;
      const rtp = p.reduce((a, x, c) => a + x * P[c], 0), m2 = p.reduce((a, x, c) => a + x * P[c] ** 2, 0);
      return { bets: roy === 250 ? "1-4" : "5", royalPays: roy, totalProb: p.reduce((a, x) => a + x, 0), rtp, sd: Math.sqrt(m2 - rtp * rtp), hit: 1 - p[0], p: Object.fromEntries(cats.map((c, i) => [c, p[i]])) };
    });
    console.log(n, "exact RTP bet5", pct(report.exact[n][1].rtp, 5), "| bets 1-4", pct(report.exact[n][0].rtp, 5), "hit", pct(report.exact[n][1].hit), "sd", report.exact[n][1].sd.toFixed(3), "Σp", report.exact[n][1].totalProb.toFixed(9));
  }
  console.log("solve done", (Date.now() - t0) / 1000, "s");
  if (!LABEL) {
  const ev = await pool(me, { job: "evaluators", shared, url });
  report.evaluators = { mismatches: ev.reduce((a, r) => { for (const k in r.bad) a[k] = (a[k] ?? 0) + r.bad[k]; return a; }, {}), examples: ev.flatMap((r) => r.ex).slice(0, 5), wildSuitClasses: ev.reduce((a, r) => a + r.nCanon, 0), symmetryChecks: ev.reduce((a, r) => a + r.sym, 0), symmetryBad: ev.reduce((a, r) => a + r.symBad, 0), engineMsFor3Deuces: ev[0].ms3 };
  console.log("evaluators", JSON.stringify(report.evaluators), (Date.now() - t0) / 1000, "s");
  }
  // payout linearity: engine payouts at every bet, client table agreement
  const E = await import(url); const payBad = [];
  VN.forEach((n) => V[n].cats.forEach((c, i) => { for (let b = 1; b <= 5; b++) {
    const want = (i === V[n].cats.length - 1 && b === 5 ? 800 : V[n].pay[i]) * b;
    const got = [E.pv.calcVariantPayout(n, c, b), ...(n === "jacks-or-better" ? [E.vp.calcPayout(c, b)] : [])];
    const row = E.cPoker.PAYTABLES[n].find((r) => r.code === c); got.push(row ? E.cPoker.rowPayout(row, b) : 0);
    if (got.some((g) => g !== want)) payBad.push({ n, c, b, want, got });
  } }));
  report.payoutMismatches = payBad; console.log("payout mismatches", payBad.length);
  const sims = await pool(me, { job: "sim", shared, url });
  for (const n of VN) {
    const x = report.exact[n][1], cats = V[n].cats; report.sim[n] = {};
    for (const kind of LABEL ? ["real"] : ["fast", "real"]) {
      const N = sims.reduce((a, s) => a + (kind === "fast" ? s.fast[n].n : s.realN), 0);
      const c = cats.map((_, i) => sims.reduce((a, s) => a + s[kind][n].c[i], 0));
      const pays = cats.map((k) => E.pv.calcVariantPayout(n, k, 5) / 5); const rtp = c.reduce((a, k, i) => a + k * pays[i], 0) / N, se = x.sd / Math.sqrt(N);
      const events = Object.fromEntries(cats.map((k, i) => [k, { obs: c[i], exp: +(N * x.p[k]).toFixed(1), z: +zCount(c[i], N, x.p[k]).toFixed(2) }]));
      report.sim[n][kind] = { N, rtp, se, z: (rtp - x.rtp) / se, maxAbsZ: Math.max(...Object.values(events).map((e) => Math.abs(e.z))), events };
      console.log(n, kind, "N", N, "RTP", pct(rtp), "se", pct(se), "z", ((rtp - x.rtp) / se).toFixed(2), "max|z| events", report.sim[n][kind].maxAbsZ, flag(report.sim[n][kind].maxAbsZ));
    }
  }
  const NR = sims.reduce((a, s) => a + s.realN, 0); const pos = sims[0].deckPos.map((_, i) => sims.reduce((a, s) => a + s.deckPos[i], 0));
  const chi = chi2(pos, pos.map(() => NR / 52)); report.deckUniformity = { decks: NR, chi, df: 510, z: chiZ(chi, 510) };
  report.clientVerify = { hands: sims.reduce((a, s) => a + s.verified, 0), bad: sims.reduce((a, s) => a + s.real["jacks-or-better"].clientBad, 0) };
  console.log("deck chi", report.deckUniformity, "client", report.clientVerify, (Date.now() - t0) / 1000, "s"); save("poker" + (LABEL ? "-real-" + LABEL : ""), report);
}
