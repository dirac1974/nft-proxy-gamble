// Shared helpers: bundle the shipped engines (read-only), worker pool, fast PRNG, statistics.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "../..");
export const WORKERS = Math.min(5, Number(process.env.MATH_WORKERS ?? 5));

const SOURCES = {
  vp: "backend/src/services/videoPoker.ts",
  pv: "backend/src/services/pokerVariants.ts",
  bj: "backend/src/services/blackjack.ts",
  rl: "backend/src/services/roulette.ts",
  kn: "backend/src/services/keno.ts",
  sl: "backend/src/services/slots.ts",
  bc: "backend/src/services/baccarat.ts",
  db: "backend/src/services/derby.ts",
  chain: "backend/src/services/serverSeedChain.ts",
  cFair: "mobile/src/services/provablyFair.ts",
  cKeno: "mobile/src/services/kenoFair.ts",
  cSlot: "mobile/src/services/slotFair.ts",
  cBc: "mobile/src/services/baccaratFair.ts",
  cDb: "mobile/src/services/derbyFair.ts",
  cReplay: "mobile/src/services/blackjackReplay.ts",
  cHand: "mobile/src/components/videopoker/handEval.ts",
  cPoker: "mobile/src/components/videopoker/pokerData.ts",
  cSlotMath: "mobile/src/components/slot/slotMath.ts",
  cKenoModel: "mobile/src/components/keno/kenoModel.ts",
  cBj: "mobile/src/components/blackjack/bjLogic.ts",
  cRl: "mobile/src/components/roulette/rouletteModel.ts",
};

// Bundles current sources into the OS temp dir (nothing is written to backend/ or mobile/).
// The database client is stubbed: only pure functions are exercised.
export async function buildEngines() {
  const hashes = {};
  for (const p of Object.values(SOURCES)) {
    hashes[p] = createHash("sha256").update(readFileSync(join(ROOT, p))).digest("hex").slice(0, 16);
  }
  const key = createHash("sha256").update(JSON.stringify(hashes)).digest("hex").slice(0, 16);
  const dir = join(tmpdir(), "npg-math");
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `engines-${key}.mjs`);
  if (!existsSync(out)) {
    const req = createRequire(join(ROOT, "backend/package.json"));
    const esbuild = req("esbuild");
    const contents = Object.entries(SOURCES)
      .map(([k, p]) => `export * as ${k} from ${JSON.stringify("./" + p)};`)
      .join("\n");
    await esbuild.build({
      stdin: { contents, resolveDir: ROOT, loader: "ts" },
      bundle: true, platform: "node", format: "esm", outfile: out, logLevel: "error",
      banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);` },
      plugins: [{
        name: "stub-db-and-alias",
        setup(b) {
          b.onResolve({ filter: /db\/client\.js$/ }, () => ({ path: "db", namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const prisma = {};" }));
          b.onResolve({ filter: /^@\// }, (a) =>
            b.resolve("./" + a.path.slice(2), { resolveDir: join(ROOT, "mobile/src"), kind: a.kind }));
        },
      }],
    });
  }
  return { url: pathToFileURL(out).href, hashes };
}

// Runs `file` as WORKERS worker threads; each receives {...data, id, workers}. Resolves to messages.
export function pool(file, data, n = WORKERS) {
  return Promise.all(Array.from({ length: n }, (_, id) => new Promise((ok, bad) => {
    const w = new Worker(file, { workerData: { ...data, id, workers: n } });
    let r;
    w.on("message", (m) => { r = m; });
    w.on("error", bad);
    w.on("exit", (c) => (c === 0 ? ok(r) : bad(new Error(`worker exit ${c}`))));
  })));
}

// xoshiro128** seeded by SHA-256 of a label, so every run is reproducible. Independent of engine RNGs.
export function prng(label) {
  const d = createHash("sha256").update(label).digest();
  let a = d.readUInt32LE(0), b = d.readUInt32LE(4), c = d.readUInt32LE(8), e = d.readUInt32LE(12) | 1;
  const u32 = () => {
    let r = Math.imul(b, 5); r = Math.imul((r << 7) | (r >>> 25), 9) >>> 0;
    const t = b << 9; c ^= a; e ^= b; b ^= c; a ^= e; c ^= t; e = (e << 11) | (e >>> 21);
    return r;
  };
  const below = (n) => { // unbiased
    const lim = Math.floor(4294967296 / n) * n;
    let v = u32(); while (v >= lim) v = u32();
    return v % n;
  };
  return { u32, below };
}

// Deterministic, unique seed pair for the real hash path (same shape as production seeds).
export const seedPair = (label, i) => {
  const h = createHash("sha256").update(`${label}:${i}`).digest("hex");
  const g = createHash("sha256").update(`c:${label}:${i}`).digest("hex");
  return [h, g.slice(0, 32)];
};

export const comb = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r); };
export const zCount = (obs, n, p) => (obs - n * p) / Math.sqrt(n * p * (1 - p));
export function chi2(obs, exp) { let x = 0; for (let i = 0; i < obs.length; i++) x += (obs[i] - exp[i]) ** 2 / exp[i]; return x; }
// Wilson–Hilferty normal approximation of a chi-square statistic.
export const chiZ = (x, df) => (Math.cbrt(x / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
export const pct = (x, d = 4) => (100 * x).toFixed(d) + "%";
export const flag = (z) => (Math.abs(z) > 4 ? "DEFECT" : Math.abs(z) > 3 ? "flag" : "ok");
export function save(name, obj) {
  writeFileSync(join(HERE, "results", `${name}.json`), JSON.stringify(obj, (_, v) => (typeof v === "bigint" ? v.toString() : v), 1) + "\n");
}
export const isMain = (meta) => process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === meta.url;
