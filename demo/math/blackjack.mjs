// Blackjack (6 decks, dealer hits soft 17, double any two incl. after split, split to 4, split aces one card,
// no surrender, dealer peeks): exact EV of a stated fixed strategy, then simulation of the shipped engine.
//
// Strategy: total-dependent basic strategy for these rules (table below), insurance never.
// Exactness: composition-exact dealing without replacement. The hole card is enumerated, so there is no peek
// approximation. Splits use exchangeability: the strategy for one hand never looks at the other hands' cards, so
// those cards matter only through "known to be / not to be the pair rank", which is conditioned exactly.
// NOT computed: the optimum composition-dependent strategy, which can only be slightly higher.
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { buildEngines, pool, prng, seedPair, zCount, flag, pct, save, chi2, chiZ } from "./lib.mjs";

const FAST_MS = Number(process.env.FAST_SECONDS ?? 60) * 1000, REAL_MS = Number(process.env.REAL_SECONDS ?? 30) * 1000;
// Values: 1 = ace, 10 = ten-value. up: 1..10
const btw = (u, a, b) => u >= a && u <= b;
export function decide(total, soft, pair, up, canDouble, canSplit) { // -> "split" | "double" | "stand" | "hit"
  if (canSplit && pair) {
    if (pair === 1 || pair === 8) return "split";
    if ((pair === 2 || pair === 3 || pair === 7) && btw(up, 2, 7)) return "split";
    if (pair === 4 && btw(up, 5, 6)) return "split";
    if (pair === 6 && btw(up, 2, 6)) return "split";
    if (pair === 9 && btw(up, 2, 9) && up !== 7) return "split";
  }
  if (soft) {
    if (canDouble) {
      if ((total === 13 || total === 14) && btw(up, 5, 6)) return "double";
      if ((total === 15 || total === 16) && btw(up, 4, 6)) return "double";
      if (total === 17 && btw(up, 3, 6)) return "double";
      if (total === 18 && btw(up, 2, 6)) return "double";
      if (total === 19 && up === 6) return "double";
    }
    if (total >= 19) return "stand";
    if (total === 18) return btw(up, 2, 8) ? "stand" : "hit";
    return "hit";
  }
  if (canDouble) { if (total === 9 && btw(up, 3, 6)) return "double"; if (total === 10 && btw(up, 2, 9)) return "double"; if (total === 11) return "double"; }
  if (total >= 17) return "stand";
  if (total >= 13) return btw(up, 2, 6) ? "stand" : "hit";
  if (total === 12) return btw(up, 4, 6) ? "stand" : "hit";
  return "hit";
}
const START = [0, 24, 24, 24, 24, 24, 24, 24, 24, 24, 96];

function solveUpHole(u, h) { // EV per unit initial bet given up card u, hole card h; also outcome facts
  const n = START.slice(); n[u]--; n[h]--; let N = 310;
  // Dealer distribution from (u,h) with the current shoe n; cached by shoe composition.
  const dc = new Map(); const key = () => { let k = 0; for (let i = 1; i < 10; i++) k = k * 25 + n[i]; return k * 97 + n[10]; };
  const out = new Float64Array(6);
  const dl = (hard, ace, p) => { const soft = ace && hard <= 11, t = soft ? hard + 10 : hard; if (t > 21) { out[5] += p; return; } if (t > 17 || (t === 17 && !soft)) { out[t - 17] += p; return; }
    for (let c = 1; c <= 10; c++) if (n[c]) { const q = (p * n[c]) / N; n[c]--; N--; dl(hard + c, ace || c === 1, q); n[c]++; N++; } };
  const dealer = () => { const k = key(); let d = dc.get(k); if (!d) { out.fill(0); dl(u + h, u === 1 || h === 1, 1); d = Float64Array.from(out); dc.set(k, d); } return d; };
  const standEV = (t) => { const d = dealer(); if (t > 21) return -1; let w = d[5], l = 0; for (let i = 0; i < 5; i++) { if (17 + i < t) w += d[i]; else if (17 + i > t) l += d[i]; } return w - l; };
  // play a hand: hard sum, has ace, two-card flag; cards already removed from n
  let memo = new Map();
  const play = (hard, ace, two) => { const soft = ace && hard <= 11, t = soft ? hard + 10 : hard; if (t >= 21) return t > 21 ? -1 : standEV(21);
    const act = decide(t, soft, 0, u, two, false); if (act === "stand") return standEV(t);
    let k; if (!two) { k = key(); const m = memo.get(k); if (m !== undefined) return m; } let ev = 0;
    for (let c = 1; c <= 10; c++) if (n[c]) { const q = n[c] / N; n[c]--; N--; const nh = hard + c, na = ace || c === 1;
      if (act === "double") { const s2 = na && nh <= 11; ev += q * 2 * standEV(s2 ? nh + 10 : nh); } else ev += q * play(nh, na, false); n[c]++; N++; }
    if (!two) memo.set(k, ev); return ev; };
  const splitEV = (p) => { // called with both original pair cards removed
    if (p === 1) { let e = 0; for (let c = 1; c <= 10; c++) if (n[c]) { const q = n[c] / N; n[c]--; N--; e += q * standEV(c === 1 ? 12 : 11 + c); n[c]++; N++; } return 2 * e; }
    const N0 = N, P0 = n[p], F0 = new Map(), G0 = new Map(), save = () => memo;
    const withRemoved = (j, fn) => { n[p] -= j; N -= j; const old = save(); memo = new Map(); const r = fn(); memo = old; n[p] += j; N += j; return r; };
    const F = (j, k) => { const id = j * 10 + k; if (F0.has(id)) return F0.get(id); let r;
      if (k === 0) r = withRemoved(j, () => { let e = 0, w = 0; for (let c = 1; c <= 10; c++) if (c !== p && n[c]) { const q = n[c]; w += q; n[c]--; N--; e += q * play(p + c, c === 1, true); n[c]++; N++; } return e / w; });
      else { const q = (P0 - j) / (N0 - j - (k - 1) - 1); r = (F(j, k - 1) - q * F(j + 1, k - 1)) / (1 - q); } F0.set(id, r); return r; };
    const G = (j, k) => { const id = j * 10 + k; if (G0.has(id)) return G0.get(id); let r; // hand (p,p), its second p counted in j
      if (k === 0) r = withRemoved(j, () => play(2 * p, false, true)); else { const q = (P0 - j) / (N0 - j - (k - 1)); r = (G(j, k - 1) - q * G(j + 1, k - 1)) / (1 - q); } G0.set(id, r); return r; };
    let ev = 0; const go = (H, pend, a, b, c, pr) => { if (!pend) { ev += pr * ((b ? b * F(a, b - 1) : 0) + (c ? c * G(a, b) : 0)); return; }
      const q = (P0 - a) / (N0 - a - b); if (H < 4) go(H + 1, pend + 1, a + 1, b, c, pr * q); else go(H, pend - 1, a + 1, b, c + 1, pr * q); go(H, pend - 1, a, b + 1, c, pr * (1 - q)); };
    go(2, 2, 0, 0, 0, 1); return ev; };
  const dBJ = u + h === 11 && (u === 1 || h === 1), r = { ev: 0, pBJ: 0, dBJ, pSplit: 0, evSplit: 0 };
  for (let a = 1; a <= 10; a++) { const qa = n[a] / N; n[a]--; N--; for (let b = 1; b <= 10; b++) if (n[b]) { const q = (qa * n[b]) / N; n[b]--; N--;
      const nat = a + b === 11 && (a === 1 || b === 1); let e;
      if (nat) { e = dBJ ? 0 : 1.5; r.pBJ += q; } else if (dBJ) e = -1; else {
        const hard = a + b, ace = a === 1 || b === 1, soft = ace, t = soft ? hard + 10 : hard;
        if (a === b && decide(t, soft, a, u, true, true) === "split") { e = splitEV(a); r.pSplit += q; r.evSplit += q * e; } else e = play(hard, ace, true); }
      r.ev += q * e; n[b]++; N++; } n[a]++; N++; }
  return r;
}

if (!isMainThread) {
  const { job, id, workers, url } = workerData;
  if (job === "exact") { const res = []; let i = 0; for (let u = 1; u <= 10; u++) for (let h = 1; h <= 10; h++) if (i++ % workers === id) { const p = (START[u] / 312) * ((START[h] - (u === h ? 1 : 0)) / 311); res.push({ u, h, p, ...solveUpHole(u, h) }); } parentPort.postMessage(res); }
  if (job === "sim") {
    const E = await import(url), B = E.bj, val = (c) => { const r = c % 13; return r === 12 ? 1 : r >= 8 ? 10 : r + 2; };
    const mk = () => ({ n: 0, ret: 0, ret2: 0, wag: 0, hit: 0, pBJ: 0, dBJ: 0, both: 0, split: 0, splitNet: 0, up: new Array(11).fill(0), upNet: new Array(11).fill(0), hands: [0, 0, 0, 0, 0], bad: 0 });
    const opts = { numDecks: 6, dealerHitsSoft17: true }, BET = 2;
    const round = (shoe, S, seq) => { let s = B.deal(shoe, BET, opts); const up = val(s.dealer[0]), pb = s.playerBlackjack, db = s.dealerBlackjack; if (s.phase === "insurance") s = B.resolveInsurance(s, false, shoe); let sp = false;
      while (s.phase === "player") { const h = s.hands[s.active], v = B.handValue(h.cards), two = h.cards.length === 2, x = val(h.cards[0]), y = val(h.cards[1]); const a = decide(v.total, v.soft, two && x === y ? x : 0, up, two, s.hands.length < 4); if (a === "split") sp = true; s = B.applyAction(s, a, shoe); }
      const net = s.netProfit / BET; S.n++; S.ret += net; S.ret2 += net * net; S.wag += s.totalWagered / BET; if (s.totalReturn > 0) S.hit++; if (pb) S.pBJ++; if (db) S.dBJ++; if (pb && db) S.both++; if (sp) { S.split++; S.splitNet += net; } S.up[up]++; S.upNet[up] += net; S.hands[s.hands.length]++;
      if (seq) { const dealt = s.cursor, used = s.hands.reduce((q, h) => q + h.cards.length, 0) + s.dealer.length; if (dealt !== used) S.bad++; } return s; };
    const fast = mk(), R = prng(`bj${id}`), shoe = Array.from({ length: 312 }, (_, i) => i % 52); let t0 = Date.now();
    while (Date.now() - t0 < FAST_MS) for (let k = 0; k < 2000; k++) { for (let i = 0; i < 44; i++) { const j = i + R.below(312 - i), x = shoe[i]; shoe[i] = shoe[j]; shoe[j] = x; } round(shoe, fast, true); }
    const real = mk(); real.pos = new Float64Array(8 * 52); real.cBad = 0; real.ver = 0; t0 = Date.now(); let k = 0;
    while (Date.now() - t0 < REAL_MS) { const [ss, cs] = seedPair(`bj${id}`, k++), sh = B.generateShoe(ss, cs, 6); for (let i = 0; i < 8; i++) real.pos[i * 52 + sh[i]]++; round(sh, real, true); if (k % 25 === 0) { real.ver++; const c = E.cFair.generateShoe(ss, cs, 6); if (c.some((x, i) => x !== sh[i])) real.cBad++; } }
    parentPort.postMessage({ fast, real });
  }
} else {
  const t0 = Date.now(), { url, hashes } = await buildEngines(), E = await import(url), me = fileURLToPath(import.meta.url), B = E.bj;
  const cells = (await pool(me, { job: "exact" })).flat(), sum = (f) => cells.reduce((a, c) => a + c.p * f(c), 0);
  const ev = sum((c) => c.ev), pU = sum((c) => (c.dBJ ? 0 : c.pBJ)), X = { ev, rtp: 1 + ev, pTotal: sum(() => 1), pPlayerBJ: sum((c) => c.pBJ), pDealerBJ: sum((c) => (c.dBJ ? 1 : 0)), pUncontestedBJ: pU, pSplit: sum((c) => c.pSplit), evFromSplits: sum((c) => c.evSplit) };
  X.byUp = Array.from({ length: 10 }, (_, i) => { const q = cells.filter((c) => c.u === i + 1), p = q.reduce((a, c) => a + c.p, 0); return { up: i + 1, p, ev: q.reduce((a, c) => a + c.p * c.ev, 0) / p }; });
  X.insuranceRtp = 3 * (96 / 311); // hole is ten given ace up
  console.log("exact", JSON.stringify(X, null, 0), (Date.now() - t0) / 1000, "s");
  // Payout rounding at every bet: engine settle on constructed naturals and even-money results.
  const byBet = [], errs = []; const mk = (shoe, bet) => B.deal(shoe, bet, { numDecks: 6, dealerHitsSoft17: true });
  for (let bet = 1; bet <= 500; bet++) { const nat = mk([12, 5, 8, 6], bet); const profit = nat.netProfit; if (nat.results[0].outcome !== "blackjack" || profit !== Math.floor(1.5 * bet)) errs.push(["bj", bet, profit]);
    let s = mk([8, 5, 9, 8, 9, 0], bet); s = B.applyAction(s, "stand", [8, 5, 9, 8, 9, 0]); if (s.totalReturn !== 2 * bet) errs.push(["win", bet, s.totalReturn]);
    s = mk([4, 3, 3, 8, 9, 9, 9], bet); s = B.applyAction(s, "double", [4, 3, 3, 8, 9, 9, 9]); if (s.totalReturn !== 4 * bet || s.totalWagered !== 2 * bet) errs.push(["double", bet, s.totalReturn]);
    byBet.push(1 + ev - pU * (1.5 - profit / bet)); }
  let ins = "accepted"; try { const s = mk([0, 12, 1, 5], 1); B.resolveInsurance(s, true, []); } catch (e) { ins = e.message; }
  const rounding = { rtpEven: byBet[1], rtp1: byBet[0], rtp3: byBet[2], rtp5: byBet[4], rtp25: byBet[24], rtp499: byBet[498], errors: errs, insuranceAtBet1: ins }; console.log("rounding", rounding);
  const r = await pool(me, { job: "sim", url }); const res = { hashes, exact: X, rounding };
  for (const kind of ["fast", "real"]) { const S = (f) => r.reduce((a, x) => a + f(x[kind]), 0), n = S((s) => s.n), m = S((s) => s.ret) / n, sd = Math.sqrt(S((s) => s.ret2) / n - m * m), se = sd / Math.sqrt(n), wag = S((s) => s.wag) / n;
    const o = { n, ev: m, rtp: 1 + m, sd, se, z: (m - ev) / se, wageredPerRound: wag, rtpOnTotalWagered: 1 + m / wag, hit: S((s) => s.hit) / n, z_playerBJ: zCount(S((s) => s.pBJ), n, X.pPlayerBJ), z_dealerBJ: zCount(S((s) => s.dBJ), n, X.pDealerBJ), z_uncontested: zCount(S((s) => s.pBJ - s.both), n, pU), z_split: zCount(S((s) => s.split), n, X.pSplit), splitContribution: S((s) => s.splitNet) / n, handsPlayed: [1, 2, 3, 4].map((h) => S((s) => s.hands[h]) / n), cardAccountingBad: S((s) => s.bad), byUp: X.byUp.map((x) => ({ up: x.up, exact: x.ev, sim: S((s) => s.upNet[x.up]) / S((s) => s.up[x.up]), zCount: zCount(S((s) => s.up[x.up]), n, x.p) })) };
    o.byUp.forEach((x) => { x.z = (x.sim - x.exact) / (sd / Math.sqrt(n * X.byUp[x.up - 1].p)); });
    if (kind === "real") { const pos = r[0].real.pos.map((_, i) => r.reduce((a, x) => a + x.real.pos[i], 0)), c = chi2(pos, pos.map(() => n / 52)); o.shoe = { chi: c, df: 408, z: chiZ(c, 408) }; o.clientShoes = S((s) => s.ver); o.clientBad = S((s) => s.cBad); }
    res[kind] = o; console.log(kind, JSON.stringify(o, null, 1)); }
  console.log((Date.now() - t0) / 1000, "s"); save("blackjack", res);
}
