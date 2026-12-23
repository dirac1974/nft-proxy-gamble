// One command for the whole demo:  cd demo && npm install && npm start
// Starts Postgres, a private in-memory chain, the contracts, the API and the web app on http://localhost:3000
// Every start is a clean slate: the chain is in memory, so the database is reset to match it.
//
//   --rebuild      rebuild the web app even if a build exists
//   --no-web       API only, for development with `npx expo start --web` on port 8081
//   --lan          let phones on your network connect to the API (chain and database stay on loopback)
//   --port N       web/API port (default 3000)
//   --chain-port N --db-port N   (defaults 8545, 54329)
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startDb } from "./db.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const dirs = { contracts: path.join(root, "contracts"), backend: path.join(root, "backend"), mobile: path.join(root, "mobile") };
const flag = (n) => process.argv.includes(n);
const opt = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const PORT = opt("--port", 3000), CHAIN_PORT = opt("--chain-port", 8545), DB_PORT = opt("--db-port", 54329);
const RPC = `http://127.0.0.1:${CHAIN_PORT}`;
const WEB_DIST = path.join(dirs.mobile, "dist");

const children = new Map();
let db, stopping = false;

function node(name, args, { cwd, env = {}, prefix = true, until } = {}) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  children.set(name, child);
  let tail = "";
  const ready = new Promise((resolve, reject) => {
    const seen = (buf) => {
      const s = String(buf);
      tail = (tail + s).slice(-4000);
      if (prefix) process.stdout.write(s.replace(/^(?=.)/gm, `[${name}] `));
      if (until && until.test(tail)) resolve();
    };
    child.stdout.on("data", seen);
    child.stderr.on("data", seen);
    child.on("error", reject);
    child.on("exit", (code) => {
      children.delete(name);
      if (stopping) return;
      if (!until && code === 0) return resolve();
      const err = new Error(`${name} exited with code ${code}\n${tail}`);
      reject(err);
      if (until) void shutdown(1, err);
    });
  });
  ready.catch(() => {}); // surfaced by the awaiting caller
  return ready;
}

async function shutdown(code = 0, err) {
  if (stopping) return;
  stopping = true;
  if (err) console.error(`\n${err.message}`);
  // API first so it can finish an in-flight mint, then the chain, then the database.
  for (const name of ["api", "chain", ...children.keys()]) {
    const c = children.get(name);
    if (!c) continue;
    await new Promise((r) => { c.once("exit", r); c.kill("SIGTERM"); setTimeout(() => { c.kill("SIGKILL"); r(); }, 4000).unref(); });
  }
  await db?.stop().catch(() => {});
  process.exit(code);
}

const portFree = (port) => new Promise((resolve) => {
  const s = net.createServer().once("error", () => resolve(false)).once("listening", () => s.close(() => resolve(true)));
  s.listen(port, "127.0.0.1");
});

// The minter signs with one of Hardhat's published development keys. They are public knowledge and only
// work here because the contracts refuse to run on any chain except 31337.
function minterKey(minter) {
  const { HDNodeWallet, Mnemonic } = createRequire(path.join(dirs.contracts, "package.json"))("ethers");
  const m = Mnemonic.fromPhrase("test test test test test test test test test test test junk");
  for (let i = 0; i < 20; i++) {
    const w = HDNodeWallet.fromMnemonic(m, `m/44'/60'/0'/0/${i}`);
    if (w.address.toLowerCase() === minter.toLowerCase()) return w.privateKey;
  }
  throw new Error(`Minter ${minter} is not a Hardhat development account`);
}

async function waitForHttp(url, ms = 60_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return r; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${url} did not answer within ${ms / 1000}s`);
}

async function main() {
  for (const [name, dir] of Object.entries(dirs)) {
    if (name === "mobile" && flag("--no-web")) continue; // only needed to build the web app
    if (!existsSync(path.join(dir, "node_modules"))) throw new Error(`Run "npm ci" in ${name}/ first (or "npm run setup" in demo/).`);
  }
  for (const [what, port] of [["Web/API", PORT], ["Chain", CHAIN_PORT], ["Database", DB_PORT]]) {
    if (!(await portFree(port))) throw new Error(`${what} port ${port} is already in use. Close that program or pass a different port.`);
  }

  const hardhat = path.join(dirs.contracts, "node_modules/hardhat/internal/cli/bootstrap.js");
  const prisma = path.join(dirs.backend, "node_modules/prisma/build/index.js");
  const noWeb = flag("--no-web");
  const needWeb = !noWeb && (flag("--rebuild") || !existsSync(path.join(WEB_DIST, "index.html")));
  if (needWeb) rmSync(WEB_DIST, { recursive: true, force: true });

  console.log("Starting database, chain" + (needWeb ? " and web build" : "") + " ...");
  const databaseUrl = `postgresql://nftp:nftp_dev@127.0.0.1:${DB_PORT}/aurum_demo`;
  await Promise.all([
    startDb({ port: DB_PORT, dir: path.join(here, ".data", `demo-${DB_PORT}`) }).then((d) => { db = d; }).then(() =>
      node("schema", [prisma, "db", "push", "--force-reset"], { cwd: dirs.backend, env: { DATABASE_URL: databaseUrl }, prefix: false })),
    node("compile", [hardhat, "compile"], { cwd: dirs.contracts, prefix: false })
      // Not "hardhat node": that one answers any web page open in the browser. See the script.
      .then(() => node("chain", ["-r", "hardhat/register", "scripts/demo-node.cjs", "--port", String(CHAIN_PORT)], { cwd: dirs.contracts, env: { HARDHAT_NETWORK: "hardhat" }, prefix: false, until: /Demo chain ready/ }))
      .then(() => node("deploy", [hardhat, "run", "scripts/deploy-demo.ts", "--network", "localhost"], { cwd: dirs.contracts, env: { CHAIN_RPC: RPC }, prefix: false })),
    needWeb
      ? node("web", [path.join(dirs.mobile, "node_modules/expo/bin/cli"), "export", "--platform", "web", "--output-dir", "dist"], { cwd: dirs.mobile, env: { CI: "1" }, prefix: false })
      : null,
  ]);

  const dep = JSON.parse(readFileSync(path.join(dirs.contracts, "deployments/demo.local.json"), "utf8"));
  const origin = `http://localhost:${PORT}`;
  void node("api", ["--import", "tsx", "src/server.ts"], {
    cwd: dirs.backend,
    until: /listening/i,
    env: {
      NODE_ENV: "development", PORT: String(PORT), DATABASE_URL: databaseUrl, JWT_SECRET: randomBytes(48).toString("hex"),
      CHAIN_RPC: RPC, CONTRACT_ADDRESS: dep.voucher, CREDIT_ADDRESS: dep.credit, MINTER_PRIVATE_KEY: minterKey(dep.minter),
      SIWE_DOMAIN: `localhost:${PORT}`, SIWE_URI: origin, ...(noWeb ? { CORS_ORIGINS: "http://localhost:8081" } : { WEB_DIST }), DEMO_LAN: String(flag("--lan")), MINT_WORKER_INTERVAL_MS: "2000",
    },
  });
  const cfg = await (await waitForHttp(`${origin}/demo/config`)).json();
  if (cfg.demo !== true || cfg.chainId !== 31337) throw new Error("API did not come up in demo mode");

  console.log(`\nAurum demo is ready: ${origin}\n  Simulated value only. No real money, no real chain. Ctrl+C to stop.`);
  if (flag("--lan")) {
    for (const a of Object.values(os.networkInterfaces()).flat()) if (a?.family === "IPv4" && !a.internal) console.log(`  Phone on the same network: http://${a.address}:${PORT}`);
  }
  if (process.send) process.send("ready");
}

process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));
process.on("message", (m) => { if (m === "stop") void shutdown(0); }); // Windows has no SIGTERM handlers
main().catch((e) => shutdown(1, e ?? new Error("Startup failed without a reason")));
