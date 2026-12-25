// Baccarat and derby: exact returns by full enumeration with own rules, engine and client agreement, seed-path simulation.
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { buildEngines, pool, seedPair, chi2, chiZ, pct, flag, save } from "./lib.mjs";

const N = Number(process.env.ROUNDS ?? 1.2e6); // per worker, each game
const BETS = ["player", "banker", "tie", "playerPair", "bankerPair"];
const PERMS = (function perms(a) { return a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])); })([1, 2, 3, 4, 5, 6]);

// Own baccarat, on point values. Banker table written out as the printed grid (rows banker 0-7, columns player's third card 0-9).
const GRID = ["1111111111", "1111111111", "1111111111", "1111111101", "0011111100", "0000111100", "0000001100", "0000000000"];
function own(v) {
  let p = (v[0] + v[2]) % 10, b = (v[1] + v[3]) % 10, bc = 2;
  if (p < 8 && b < 8) {
    if (p <= 5) { p = (p + v[4]) % 10; if (GRID[b][v[4]] === "1") { b = (b + v[5]) % 10; bc = 3; } }
    else if (b <= 5) { b = (b + v[4]) % 10; bc = 3; }
  }
  return { p, b, bc };
}
const pay = { // per coin, stake included
  player: (r) => (r.p > r.b ? 2 : r.p === r.b ? 1 : 0),
  banker: (r) => (r.b > r.p ? (r.b === 7 && r.bc === 3 ? 1 : 2) : r.p === r.b ? 1 : 0),
  tie: (r) => (r.p === r.b ? 9 : 0),
};

if (!isMainThread) {
  const { id, url } = workerData, E = await import(url);
  const bc = Object.fromEntries(BETS.map((b) => [b, [0, 0]])); let bad = 0;
  const add = (t, x) => { t[0] += x; t[1] += x * x; };
  for (let i = 0; i < N; i++) {
    const [s, c] = seedPair(`bc${id}`, i), h = E.bc.playHand(E.bc.drawCards(s, c, 0, 6));
    for (const type of BETS) add(bc[type], E.bc.betReturn({ type, amount: 1 }, h));
    if (i % 40 === 0 && JSON.stringify(E.cBc.playBaccaratHand(E.cBc.drawBaccaratCards(s, c, 0))) !== JSON.stringify(h)) bad++;
  }
  const db = { win: [0, 0], quinella: [0, 0], exacta: [0, 0] }, fields = new Array(5).fill(0), lanes = new Array(6).fill(0), orders = {};
  const key = (w) => [...w].sort((a, b) => b - a).join(), F = E.db.FIELDS.map(key);
  for (let i = 0; i < N; i++) {
    const [s, c] = seedPair(`db${id}`, i), hash = E.vp.hashServerSeed(s), w = E.db.raceCard(hash, c, 0), f = E.db.raceFinish(s, c, 0, w);
    const field = F.indexOf(key(w)); fields[field]++; if (field < 4) lanes[w.indexOf(Math.max(...w))]++; // the fifth has two joint favourites
    // Bets rotate over every horse and pair, so the simulated return is over all of them.
    const a = 1 + (i % 6), b = 1 + ((a + (Math.floor(i / 6) % 5)) % 6);
    add(db.win, E.db.derbyBetReturn({ type: "win", horses: [a], amount: 10 }, w, f) / 10);
    add(db.quinella, E.db.derbyBetReturn({ type: "quinella", horses: [a, b], amount: 10 }, w, f) / 10);
    add(db.exacta, E.db.derbyBetReturn({ type: "exacta", horses: [a, b], amount: 10 }, w, f) / 10);
    const ranks = f.map((h) => w[h - 1]).join(); if (key(w) === F[1]) orders[ranks] = (orders[ranks] ?? 0) + 1; // field 2 has six different weights
    if (i % 40 === 0 && (E.cDb.raceCard(hash, c, 0).join() !== w.join() || E.cDb.raceFinish(s, c, 0, w).join() !== f.join())) bad++;
  }
  parentPort.postMessage({ bc, db, fields, lanes, orders, bad });
} else {
  const { url, hashes } = await buildEngines(), E = await import(url);
  // --- baccarat, exact: every sequence of six point values, dealt without replacement from 416 cards.
  const count = [128, 32, 32, 32, 32, 32, 32, 32, 32, 32], card = [8, 12, 0, 1, 2, 3, 4, 5, 6, 7]; // a card with each point value
  const m = Object.fromEntries(Object.keys(pay).map((k) => [k, [0, 0, 0]])); let total = 0, ruleBad = 0;
  for (let n = 0; n < 1e6; n++) {
    const v = [...String(n).padStart(6, "0")].map(Number), left = [...count]; let p = 1;
    v.forEach((x, i) => { p *= left[x]-- / (416 - i); });
    total += p; const r = own(v), h = E.bc.playHand(v.map((x) => card[x])), ch = E.cBc.playBaccaratHand(v.map((x) => card[x]));
    if (h.playerTotal !== r.p || h.bankerTotal !== r.b || h.banker.length !== r.bc) ruleBad++;
    for (const type of Object.keys(pay)) {
      const x = pay[type](r); m[type][0] += p * x; m[type][1] += p * x * x; if (x) m[type][2] += p;
      if (E.bc.betReturn({ type, amount: 7 }, h) !== 7 * x || E.cBc.baccaratReturn({ type, amount: 7 }, ch) !== 7 * x) ruleBad++;
    }
  }
  const pair = 31 / 415; for (const k of ["playerPair", "bankerPair"]) m[k] = [12 * pair, 144 * pair, pair];
  let pairBad = 0; for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) { const h = E.bc.playHand([a, b, b, a, 0, 0]), want = a % 13 === b % 13 ? 12 : 0; if (E.bc.betReturn({ type: "playerPair", amount: 1 }, h) !== want || E.bc.betReturn({ type: "bankerPair", amount: 1 }, h) !== want) pairBad++; }
  // --- derby, exact: every finishing order of every field, chance = product of weight / weight left.
  const derby = { win: [], quinella: [], exacta: [] }; let dBad = 0, sd = { win: 0, quinella: 0, exacta: 0 }, hit = { ...sd }, probs = [];
  for (const w of E.db.FIELDS) {
    const P = PERMS.map((o) => { let left = 125, p = 1; for (const h of o) { p *= w[h - 1] / left; left -= w[h - 1]; } return p; });
    if (Math.abs(P.reduce((a, b) => a + b, 0) - 1) > 1e-12) dBad++;
    if (w === E.db.FIELDS[1]) probs = Object.fromEntries(PERMS.map((o, i) => [o.map((h) => w[h - 1]).join(), P[i]]));
    for (const type of ["win", "quinella", "exacta"]) for (let a = 1; a <= 6; a++) for (let b = 1; b <= (type === "win" ? 1 : 6); b++) {
      if (type !== "win" && a === b) continue; const horses = type === "win" ? [a] : [a, b]; let ev = 0, sq = 0, ph = 0;
      PERMS.forEach((o, i) => {
        const wins = type === "win" ? o[0] === a : type === "exacta" ? o[0] === a && o[1] === b : (o[0] === a && o[1] === b) || (o[0] === b && o[1] === a);
        const x = E.db.derbyBetReturn({ type, horses, amount: 10 }, w, o) / 10; if (x > 0 !== wins || !Number.isInteger(x * 10) || E.cDb.derbyReturn({ type, horses, amount: 10 }, w, o) !== x * 10) dBad++;
        ev += P[i] * x; sq += P[i] * x * x; if (wins) ph += P[i];
      });
      derby[type].push(ev); const k = 5 * (type === "win" ? 6 : 30); sd[type] += sq / k; hit[type] += ph / k;
    }
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const t of Object.keys(sd)) sd[t] = Math.sqrt(sd[t] - mean(derby[t]) ** 2);
  // --- simulation through the real seed path
  const sims = await pool(fileURLToPath(import.meta.url), { url }), T = sims.length * N, rows = [];
  const row = (game, bet, exact, hitP, s) => { const x = sims.reduce((a, r) => a + r[game][bet][0], 0) / T, se = s / Math.sqrt(T), z = (x - exact) / se; rows.push({ game, bet, exact, sim: x, se, z, hit: hitP, sd: s, flag: flag(z) }); };
  for (const b of BETS) row("bc", b, m[b][0], m[b][2], Math.sqrt(m[b][1] - m[b][0] ** 2));
  for (const b of Object.keys(derby)) row("db", b, mean(derby[b]), hit[b], sd[b]);
  for (const r of rows) console.log(r.game, r.bet.padEnd(11), "exact", pct(r.exact), "sim", pct(r.sim), "se", pct(r.se), "z", r.z.toFixed(2), "hit", pct(r.hit, 2), "sd", r.sd.toFixed(2), r.flag);
  const sum = (k) => sims[0][k].map((_, i) => sims.reduce((a, s) => a + s[k][i], 0));
  const keys = Object.keys(probs), seen = keys.map((k) => sims.reduce((a, s) => a + (s.orders[k] ?? 0), 0)), n2 = seen.reduce((a, b) => a + b, 0);
  const out = {
    hashes, rounds: T, totalProbability: total, baccaratMismatches: ruleBad, pairMismatches: pairBad, derbyMismatches: dBad, clientMismatches: sims.reduce((a, s) => a + s.bad, 0), clientChecked: (2 * T) / 40,
    derbyRange: Object.fromEntries(Object.entries(derby).map(([k, a]) => [k, [Math.min(...a), Math.max(...a)]])),
    fieldChiZ: chiZ(chi2(sum("fields"), Array(5).fill(T / 5)), 4), favouriteLaneChiZ: chiZ(chi2(sum("lanes"), Array(6).fill(sum("lanes").reduce((a, b) => a + b, 0) / 6)), 5),
    orderChiZ: chiZ(chi2(seen, keys.map((k) => probs[k] * n2)), 719), ordersSampled: n2, rows,
  };
  const { rows: _r, hashes: _h, ...show } = out; console.log(show); save("tables", out);
}
