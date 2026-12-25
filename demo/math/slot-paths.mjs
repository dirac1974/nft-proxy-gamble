// Second, structurally different check of the slot pay evaluator: walk each of the 243 left-to-right paths.
import { buildEngines, prng } from "./lib.mjs";
const { url } = await buildEngines(), E = await import(url), S = E.sl, R = prng("paths"); let bad = 0, wins = 0, wildWins = 0, control = 0; const N = 300000;
for (let t = 0; t < N; t++) {
  const g = S.gridFromStops(S.REEL_STRIPS.map((s) => R.below(s.length))), m = [1, 2, 8, 15][t % 4], L = S.BET_LEVELS[t % 5]; let pay = 0, scat = 0;
  for (const row of g) for (const x of row) if (x === "SCAT") scat++;
  const seen = new Set(); // a way of length k is identified by its first k rows
  for (let p = 0; p < 243; p++) { const rows = [p % 3, ((p / 3) | 0) % 3, ((p / 9) | 0) % 3, ((p / 27) | 0) % 3, (p / 81) | 0], first = g[rows[0]][0]; if (first === "WILD" || first === "SCAT") continue; let k = 1; while (k < 5 && (g[rows[k]][k] === first || g[rows[k]][k] === "WILD")) k++;
    // longest-only: a 3- or 4-long way pays only if no cell of the next reel extends the symbol
    if (k < 3 || (k < 5 && [0, 1, 2].some((q) => g[q][k] === first || g[q][k] === "WILD"))) continue; const id = first + rows.slice(0, k).join(""); if (seen.has(id)) continue; seen.add(id);
    const wild = rows.slice(0, k).some((q, i) => g[q][i] === "WILD"); pay += S.PAYTABLE[first][k - 3] * L * (wild ? m : 1); if (wild) wildWins++; }
  const got = S.evaluateSpin(g, L, m); if (got.waysWin !== pay || got.scatter.payout !== ({ 3: 4, 4: 15, 5: 100 }[scat] ?? 0) * 25 * L) bad++; if (pay) wins++; if (S.evaluateSpin(g, L, m + 1).waysWin !== pay) control++;
}
console.log({ grids: N, mismatches: bad, winning: wins, hitRateWaysOnly: wins / N, wildWays: wildWins, negativeControlMismatches: control });
