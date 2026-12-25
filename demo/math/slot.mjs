// Slot (5x3, 243 ways, free games): full enumeration of all 72,979,760 reel positions with own pay logic,
// exact free-games distribution (retriggers, multiplier weights, 1000x cap), exhaustive engine comparison, engine simulation.
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { buildEngines, pool, seedPair, prng, zCount, flag, pct, save } from "./lib.mjs";

const REAL_MS = Number(process.env.REAL_SECONDS ?? 60) * 1000;
const U = 5; // coin unit: every pay is a multiple of 5 at level 1
const CAP = 5000; // 1000 x 25 coins, in units
const MULTS = [1, 2, 3, 4, 5, 7, 8, 10, 12, 15];
const BIG = 100003; // multiplier used to compare the wild-way and pure-way parts separately

// Column window per reel/stop: counts per symbol id, wild count, scatter count.
function windows(E) {
  const S = E.sl.SYMBOLS;
  return E.sl.REEL_STRIPS.map((st) => st.map((_, p) => {
    const c = new Uint8Array(13); for (let k = 0; k < 3; k++) c[S.indexOf(st[(p + k) % st.length])]++;
    return { c, w: c[0], s: c[1] };
  }));
}

if (!isMainThread) {
  const { job, id, workers, url } = workerData; const E = await import(url);
  if (job === "enum") {
    const W = windows(E), pay = E.sl.SYMBOLS.map((s) => (E.sl.PAYTABLE[s] ?? [0, 0, 0]).map((x) => x / U));
    const SC = [0, 0, 0, 4 * 5, 15 * 5, 100 * 5]; // scatter pays, x bet, in units
    const hist = MULTS.map(() => [new Float64Array(CAP + 1), new Float64Array(CAP + 1)]);
    const o = { n: 0, pure: 0, wild: 0, scat: 0, hit: 0, ldw: 0, trig: 0, scN: [0, 0, 0, 0, 0, 0], maxBase: 0, engBad: 0, ex: [] , sumW: MULTS.map(() => [0, 0])};
    const check = workerData.check;
    for (let a = 0; a < W[0].length; a++) {
      if (a % workers !== id) continue; const A = W[0][a]; const syms = []; for (let s = 2; s < 13; s++) if (A.c[s]) syms.push(s);
      for (let b = 0; b < W[1].length; b++) { const Bw = W[1][b];
        for (let c = 0; c < W[2].length; c++) { const C = W[2][c]; const act = [];
          for (const s of syms) { const t = A.c[s] * (Bw.c[s] + Bw.w) * (C.c[s] + C.w); if (t) act.push([s, t, A.c[s] * Bw.c[s] * C.c[s]]); }
          const sc3 = A.s + Bw.s + C.s;
          for (let d = 0; d < W[3].length; d++) { const D = W[3][d];
            for (let e = 0; e < W[4].length; e++) { const F = W[4][e];
              let P = 0, V = 0;
              for (let i = 0; i < act.length; i++) {
                const [s, all, pu] = act[i], d4 = D.c[s] + D.w; let al = all, pr = pu, k = 0;
                if (d4) { al *= d4; pr *= D.c[s]; k = 1; const d5 = F.c[s] + F.w; if (d5) { al *= d5; pr *= F.c[s]; k = 2; } }
                const y = pay[s][k]; P += y * pr; V += y * (al - pr);
              }
              const sc = sc3 + D.s + F.s, S = SC[sc] ?? 0, tr = sc >= 3 ? 1 : 0, base = P + V + S;
              o.n++; o.pure += P; o.wild += V; o.scat += S; o.scN[sc]++; o.trig += tr; if (base) { o.hit++; if (base < 5) o.ldw++; } if (base > o.maxBase) o.maxBase = base;
              for (let m = 0; m < MULTS.length; m++) { const w = P + S + MULTS[m] * V; hist[m][tr][w > CAP ? CAP : w]++; o.sumW[m][tr] += w; }
              if (check) { const r = E.sl.evaluateSpin(E.sl.gridFromStops([a, b, c, d, e]), 1, BIG); if (r.totalWin !== U * (P + S + BIG * V) || r.scatter.count !== sc) { o.engBad++; if (o.ex.length < 3) o.ex.push([a, b, c, d, e, r.totalWin, U * (P + S + BIG * V)]); } }
            } } } } }
    o.hist = hist; parentPort.postMessage(o);
  }
  if (job === "sim") {
    const opts = E.sl.FEATURE_OPTIONS, t0 = Date.now(), W = E.sl;
    const r = { n: 0, base: 0, base2: 0, hit: 0, ldw: 0, trig: 0, sc: [0, 0, 0, 0, 0, 0], stops: W.REEL_STRIPS.map((s) => new Array(s.length).fill(0)), f: opts.map((o) => ({ n: 0, sum: 0, sum2: 0, played: 0, retr: [0, 0, 0, 0], capped: 0, mult: o.multipliers.map(() => 0), replayBad: 0 })), verified: 0, verifyBad: 0, levelBad: 0 };
    while (Date.now() - t0 < REAL_MS) {
      const [ss, cs] = seedPair(`slot:${id}`, r.n); const b = W.resolveBaseSpin(ss, cs, 1); r.n++;
      r.base += b.baseWin; r.base2 += b.baseWin ** 2; if (b.baseWin) { r.hit++; if (b.baseWin < 25) r.ldw++; } r.sc[b.spin.scatter.count]++; b.spin.stops.forEach((p, i) => r.stops[i][p]++);
      if (r.n % 200 === 0) { r.verified++; if (!E.cSlot.isSlotVerified(E.cSlot.verifySlotRound(ss, E.vp.hashServerSeed(ss), cs, [b.spin]))) r.verifyBad++;
        for (const L of [2, 5, 10, 20]) if (W.resolveBaseSpin(ss, cs, L).baseWin !== b.baseWin * L) r.levelBad++; }
      if (!b.featureTriggered) continue; r.trig++;
      opts.forEach((o, i) => {
        const x = W.resolveFeature(ss, cs, 1, o.id, b.baseWin), f = r.f[i]; f.n++; f.sum += x.totalWin; f.sum2 += x.totalWin ** 2; f.played += x.played; f.retr[x.retriggers]++; if (x.capped) f.capped++;
        for (const s of x.spins) f.mult[o.multipliers.indexOf(s.multiplier)]++;
        // independent replay of the control flow
        let left = o.spins, k = 0, rt = 0, sum = 0; while (left-- > 0) { const s = x.spins[k++]; if (!s || s.nonce !== k) { f.replayBad++; break; } sum += s.totalWin; if (s.grid.flat().filter((q) => q === "SCAT").length >= 3 && rt < 3) { rt++; left += o.spins; } }
        if (k !== x.played || sum !== x.rawWin || x.totalWin !== Math.min(sum, 25000 - b.baseWin)) f.replayBad++;
        if (r.trig % 20 === 0) { r.verified++; const v = E.cSlot.verifySlotRound(ss, E.vp.hashServerSeed(ss), cs, [b.spin, ...x.spins], o); if (!E.cSlot.isSlotVerified(v)) r.verifyBad++;
          for (const L of [2, 5, 10, 20]) if (W.resolveFeature(ss, cs, L, o.id, b.baseWin * L).totalWin !== x.totalWin * L) r.levelBad++; }
      });
    }
    parentPort.postMessage(r);
  }
} else {
  const t0 = Date.now(), { url, hashes } = await buildEngines(), E = await import(url), me = fileURLToPath(import.meta.url);
  const parts = await pool(me, { job: "enum", url, check: process.env.NO_ENGINE_CHECK ? 0 : 1 });
  const add = (f) => parts.reduce((a, p) => a + f(p), 0); const N = add((p) => p.n);
  const H = MULTS.map((_, m) => [0, 1].map((t) => { const h = new Float64Array(CAP + 1); parts.forEach((p) => p.hist[m][t].forEach((x, i) => (h[i] += x / N))); return h; }));
  const pTrig = add((p) => p.trig) / N, unit = 5; // units per 1x bet
  const X = { cycle: N, triggerCombos: add((p) => p.trig), waysPureRtp: add((p) => p.pure) / N / unit, waysWildRtp: add((p) => p.wild) / N / unit, scatterRtp: add((p) => p.scat) / N / unit, hitFrequency: add((p) => p.hit) / N };
  X.ldwShareOfHits = add((p) => p.ldw) / add((p) => p.hit); X.baseRtp = X.waysPureRtp + X.waysWildRtp + X.scatterRtp;
  X.maxBaseX = Math.max(...parts.map((p) => p.maxBase)) / unit; X.scatterCounts = [0, 1, 2, 3, 4, 5].map((k) => add((p) => p.scN[k])); X.pTrig = pTrig;
  const constDiff = Object.fromEntries(Object.entries(E.sl.MATH).map(([k, v]) => [k, X[k] - v]));
  const engineCheck = { grids: process.env.NO_ENGINE_CHECK ? 0 : N, mismatches: add((p) => p.engBad), ex: parts.flatMap((p) => p.ex).slice(0, 3) };
  console.log("enumeration", JSON.stringify({ ...X }), "\nvs MATH constants", JSON.stringify(constDiff), "\nengine evaluateSpin over all grids", JSON.stringify(engineCheck), (Date.now() - t0) / 1000, "s");
  // Exact feature: state = retriggers used; spin t is played while t <= N0*(1+r)
  const conv = (d, h, out) => { const nz = []; h.forEach((x, i) => x && nz.push(i)); for (let i = 0; i <= CAP; i++) { const x = d[i]; if (x < 1e-300) continue; for (const j of nz) { const k = i + j; out[k > CAP ? CAP : k] += x * h[j]; } } };
  const baseTrig = H[0][1], base0 = H[0][0]; // m=1
  const mean = (h) => h.reduce((a, x, i) => a + x * i, 0);
  const exact = E.sl.FEATURE_OPTIONS.map((o) => {
    const tw = o.weights.reduce((a, b) => a + b, 0); const A = new Float64Array(CAP + 1), Bt = new Float64Array(CAP + 1); let mu = 0;
    o.multipliers.forEach((m, i) => { const q = MULTS.indexOf(m), w = o.weights[i] / tw; for (let k = 0; k <= CAP; k++) { A[k] += w * H[q][0][k]; Bt[k] += w * H[q][1][k]; } mu += (w * add((p) => p.sumW[q][0] + p.sumW[q][1])) / N; });
    let D = [0, 1, 2, 3].map(() => new Float64Array(CAP + 1)); D[0][0] = 1; const done = new Float64Array(CAP + 1), pR = [0, 0, 0, 0]; let eSpins = 0;
    for (let t = 1; t <= 4 * o.spins; t++) {
      const nx = [0, 1, 2, 3].map(() => new Float64Array(CAP + 1));
      for (let r = 0; r < 4; r++) { if (t > o.spins * (1 + r)) continue; const m = D[r].reduce((a, x) => a + x, 0); if (!m) continue; eSpins += m; conv(D[r], A, nx[r]); conv(D[r], Bt, nx[r < 3 ? r + 1 : 3]); }
      D = nx; for (let r = 0; r < 4; r++) if (t === o.spins * (1 + r)) { D[r].forEach((x, i) => (done[i] += x)); pR[r] = D[r].reduce((a, x) => a + x, 0); D[r] = new Float64Array(CAP + 1); }
    }
    let eCap = 0, e2 = 0, pCap = 0; const cum = new Float64Array(CAP + 2); for (let i = CAP; i >= 0; i--) cum[i] = cum[i + 1] + done[i];
    for (let b = 0; b <= CAP; b++) { const pb = baseTrig[b]; if (!pb) continue; const room = CAP - b; for (let i = 0; i <= CAP; i++) { const f = i < room ? i : room, q = pb * done[i]; eCap += q * f; e2 += q * (b + f) ** 2; } pCap += pb * cum[room]; }
    const m2 = base0.reduce((a, x, i) => a + x * i * i, 0) + e2, rtp = mean(base0) + mean(baseTrig) + eCap;
    const rawMean = eSpins * mu, f1 = eCap / pTrig, f2 = done.reduce((a, x, i) => a + x * i * i, 0);
    return { id: o.id, spins: o.spins, rtp: rtp / unit, rtpUncapped: X.baseRtp + (pTrig * rawMean) / unit, stated: o.rtp / 100, featureAvgX: f1 / unit, featureSdX: Math.sqrt(f2 - f1 * f1) / unit, sdPerRoundX: Math.sqrt(m2 - rtp * rtp) / unit, eSpins, pRetr: pR, pCapGivenTrigger: pCap / pTrig, featureZero: done[0], probTotal: done.reduce((a, x) => a + x, 0) };
  });
  exact.forEach((x) => console.log(x.id, "RTP", pct(x.rtp, 4), "uncapped", pct(x.rtpUncapped, 4), "stated", pct(x.stated, 3), "sd", x.sdPerRoundX.toFixed(3), "avg feature", x.featureAvgX.toFixed(2) + "x", "spins", x.eSpins.toFixed(4), "P(cap|trig)", x.pCapGivenTrigger.toExponential(3)));
  console.log("exact done", (Date.now() - t0) / 1000, "s");
  const sim = await pool(me, { job: "sim", url }); const S = (f) => sim.reduce((a, r) => a + f(r), 0), n = S((r) => r.n);
  const sdBase = Math.sqrt([...Array(CAP + 1)].reduce((a, _, i) => a + (base0[i] + baseTrig[i]) * i * i, 0) / 25 - X.baseRtp ** 2);
  const bRtp = S((r) => r.base) / n / 25, trig = S((r) => r.trig), se = sdBase / Math.sqrt(n);
  const ev = { hit: zCount(S((r) => r.hit), n, X.hitFrequency), ldw: zCount(S((r) => r.ldw), n, X.hitFrequency * X.ldwShareOfHits), trigger: zCount(trig, n, pTrig), scatters: [0, 1, 2, 3, 4, 5].map((k) => +zCount(S((r) => r.sc[k]), n, X.scatterCounts[k] / N).toFixed(2)) };
  let worst = 0; const stopZ = E.sl.REEL_STRIPS.map((st, i) => { let c = 0; st.forEach((_, p) => { const q = S((r) => r.stops[i][p]), e = n / st.length; c += (q - e) ** 2 / e; worst = Math.max(worst, Math.abs(zCount(q, n, 1 / st.length))); }); return +((c - (st.length - 1)) / Math.sqrt(2 * (st.length - 1))).toFixed(2); });
  const simOut = { spins: n, baseRtp: bRtp, baseSe: se, baseZ: (bRtp - X.baseRtp) / se, sdBase, events: ev, stopChiZ: stopZ, worstStopZ: worst, clientVerified: S((r) => r.verified), clientBad: S((r) => r.verifyBad), betLevelScalingMismatches: S((r) => r.levelBad), options: exact.map((x, i) => {
    const F = (g) => S((r) => g(r.f[i])), k = F((f) => f.n), avg = F((f) => f.sum) / k / 25, s = Math.sqrt(F((f) => f.sum2) / k / 625 - avg * avg), fse = s / Math.sqrt(k), o = E.sl.FEATURE_OPTIONS[i], tw = o.weights.reduce((a, b) => a + b, 0), played = F((f) => f.played);
    const rtp = bRtp + (S((r) => r.f[i].sum) / 25) / n, rse = x.sdPerRoundX / Math.sqrt(n);
    return { id: x.id, features: k, avgX: avg, avgSe: fse, avgZ: (avg - x.featureAvgX) / fse, rtp, se: rse, z: (rtp - x.rtp) / rse, retrZ: [0, 1, 2, 3].map((q) => +zCount(F((f) => f.retr[q]), k, x.pRetr[q]).toFixed(2)), multZ: o.multipliers.length > 1 ? o.weights.map((w, q) => +zCount(F((f) => f.mult[q]), played, w / tw).toFixed(2)) : [], capped: F((f) => f.capped), cappedExp: k * x.pCapGivenTrigger, replayBad: F((f) => f.replayBad) };
  }) };
  console.log("sim", JSON.stringify(simOut, null, 1), (Date.now() - t0) / 1000, "s"); save("slot", { hashes, enumeration: X, constDiff, engineCheck, exact, sim: simOut });
}
