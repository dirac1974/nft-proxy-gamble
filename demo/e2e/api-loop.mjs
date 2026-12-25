// Full money-shaped loop against the REAL local stack (no mocks), with simulated value:
//   sign in -> licence checks -> simulated purchase -> all games -> cash out -> mint -> verify record
//   -> transfer -> redeem -> replay attempts rejected.
// Needs the demo running (npm start). Four players run concurrently; every game is covered twice.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const { Contract, JsonRpcProvider, Network, Wallet, keccak256, toUtf8Bytes } = createRequire(path.join(root, "backend/package.json"))("ethers");
const BASE = process.env.DEMO_URL ?? "http://localhost:3000";
const ROUNDS = Number(process.env.ROUNDS ?? 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cfg = await (await fetch(`${BASE}/demo/config`)).json();
assert.equal(cfg.demo, true);
assert.equal(cfg.chainId, 31337);
// Everything on-chain goes through the API's restricted /rpc proxy, exactly as the app does.
const net = Network.from(31337);
const provider = new JsonRpcProvider(`${BASE}/rpc`, net, { staticNetwork: net, batchMaxCount: 1, pollingInterval: 250 });
const VOUCHER = [
  "function redeem(uint256)", "function safeTransferFrom(address,address,uint256,uint256,bytes)",
  "function balanceOf(address,uint256) view returns (uint256)", "function coinBalance(uint256) view returns (uint256)",
  "function recordHashOf(uint256) view returns (bytes32)", "function playSummaryOf(uint256) view returns (bytes32)", "function statusOf(uint256) view returns (uint8)", "function uri(uint256) view returns (string)",
];
const credit = new Contract(cfg.creditAddress, ["function balanceOf(address) view returns (uint256)"], provider);

class Player {
  constructor(name) { this.name = name; this.wallet = new Wallet(Wallet.createRandom().privateKey, provider); this.voucher = new Contract(cfg.voucherAddress, VOUCHER, this.wallet); }
  async call(method, url, body, expect) {
    for (let i = 0; ; i++) {
      const r = await fetch(BASE + url, { method, headers: { "content-type": "application/json", ...(this.token && { authorization: `Bearer ${this.token}` }) }, body: body && JSON.stringify(body) });
      if (r.status === 429 && i < 35 && expect !== 429) { await sleep(2000); continue; } // the limiter is real; wait it out
      const json = await r.json().catch(() => null);
      if (expect !== undefined) assert.equal(r.status, expect, `${this.name} ${method} ${url}: ${r.status} ${JSON.stringify(json)}`);
      else assert.ok(r.ok, `${this.name} ${method} ${url}: ${r.status} ${JSON.stringify(json)}`);
      if (json?.coinBalance !== undefined) this.balance = json.coinBalance;
      return json;
    }
  }
  post(url, body, expect) { return this.call("POST", url, body, expect); }
  get(url, expect) { return this.call("GET", url, undefined, expect); }
  async signIn() {
    const { message } = await this.get(`/auth/nonce?address=${this.wallet.address}`);
    this.token = (await this.post("/auth/verify", { address: this.wallet.address, message, signature: await this.wallet.signMessage(message) })).token;
  }
}

// Start a session the way the app does: hold the server's commitment first, then choose a client seed.
async function start(p, url, body = {}) {
  const { nextServerSeedHash: committed } = await p.get("/fairness/commitment");
  const s = await p.post(url, { ...body, clientSeed: seed(), expectedServerSeedHash: committed });
  assert.equal(s.serverSeedHash, committed, "session must use the seed committed beforehand");
  return s;
}
const seed = () => `e2e_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
const BJ_DONE = (s) => s.serverSeed !== undefined;

const GAMES = {
  "video-poker": async (p) => {
    const bets = [{ game: "jacks-or-better" }, { game: "deuces-wild", lines: 10 }, { game: "double-joker", mode: "reel", lines: 9 }, { game: "bonus-poker", mode: "times", lines: 3 }, { game: "jacks-or-better", mode: "carry", lines: 3 }];
    const { sessionId } = await start(p, "/game/start-session", { coins: 5, ...bets[Math.floor(Math.random() * bets.length)] });
    await p.post("/game/deal", { sessionId });
    await p.post("/game/draw", { sessionId, holds: [true, true, false, false, false] });
  },
  blackjack: async (p) => {
    const { sessionId } = await start(p, "/blackjack/start-session");
    let s = await p.post("/blackjack/deal", { sessionId, bet: 10 });
    for (let i = 0; !BJ_DONE(s) && i < 12; i++) {
      s = /insurance/i.test(JSON.stringify(s.phase ?? s.status ?? "")) ? await p.post("/blackjack/insurance", { sessionId, take: false }) : await p.post("/blackjack/action", { sessionId, action: "stand" });
    }
    assert.ok(BJ_DONE(s), "blackjack hand never settled");
  },
  roulette: async (p) => {
    const { sessionId } = await start(p, "/roulette/start-session");
    await p.post("/roulette/spin", { sessionId, bets: [{ type: "red", amount: 10 }, { type: "straight", amount: 1, numbers: [17] }] });
  },
  keno: async (p) => {
    const quad = Math.random() < 0.5;
    const { sessionId } = await start(p, "/keno/start-session", { mode: quad ? "quad" : "single" });
    const card = (o) => ({ spots: [1, 2, 3, 4, 5].map((n) => n + o), bet: 10 });
    await p.post("/keno/play", { sessionId, cards: quad ? [0, 10, 20, 30].map(card) : [card(0)] });
  },
  slot: async (p) => {
    const { sessionId } = await start(p, "/slots/start-session");
    const r = await p.post("/slots/spin", { sessionId, betLevel: 1 });
    if (r.feature.triggered) await p.post("/slots/feature", { sessionId, option: r.feature.defaultOption });
  },
  baccarat: async (p) => {
    const { sessionId } = await start(p, "/baccarat/start-session");
    await p.post("/baccarat/play", { sessionId, bets: [{ type: "banker", amount: 10 }, { type: "tie", amount: 1 }] });
  },
  derby: async (p) => {
    const { sessionId, weights } = await start(p, "/derby/start-session");
    const favourite = weights.indexOf(Math.max(...weights)) + 1;
    await p.post("/derby/play", { sessionId, bets: [{ type: "win", horses: [favourite], amount: 10 }] });
  },
};

const GAME_NAMES = { "video-poker": "Video poker", blackjack: "Blackjack", roulette: "Roulette", keno: "Keno", slot: "Slot", baccarat: "Baccarat", derby: "Horse racing" };

async function until(what, fn, ms = 45_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) { const v = await fn(); if (v) return v; }
  throw new Error(`Timed out waiting for ${what}`);
}

async function loop(name, games) {
  const p = new Player(name);
  await p.signIn();

  // Licence gates: nothing works until the simulated checks pass, and an unlicensed region is refused.
  await p.post("/demo/purchase", { packId: cfg.packs[0].id, idempotencyKey: seed() }, 403);
  await p.post("/compliance/simulate", { step: "age" });
  await p.post("/compliance/simulate", { step: "region", region: cfg.regions.find((r) => !r.licensed).code });
  await p.post("/demo/purchase", { packId: cfg.packs[0].id, idempotencyKey: seed() }, 451);
  await p.post("/compliance/simulate", { step: "region", region: cfg.regions.find((r) => r.licensed).code });

  const pack = cfg.packs.find((x) => x.coins === 2500), key = seed();
  const bought = await p.post("/demo/purchase", { packId: pack.id, idempotencyKey: key });
  assert.equal(bought.coinsGranted, pack.coins);
  assert.equal(p.balance, pack.coins);
  assert.equal((await p.post("/demo/purchase", { packId: pack.id, idempotencyKey: key })).replayed, true);
  assert.equal((await p.get("/balance")).coinBalance, pack.coins, "replayed purchase must not credit twice");

  for (let i = 0; i < ROUNDS; i++) for (const g of games) await GAMES[g](p);

  const coins = Math.min((await p.get("/balance")).coinBalance, 1000), before = p.balance;
  assert.ok(coins >= 100, `${name} ran out of coins (${coins})`);
  await p.post("/wallet/cashout", { coinsToCashout: coins, idempotencyKey: seed() }, 403); // identity still missing
  await p.post("/compliance/simulate", { step: "identity" });
  const { voucherId } = await p.post("/wallet/cashout", { coinsToCashout: coins, idempotencyKey: seed() });
  assert.equal(p.balance, before - coins);
  const v = await until("mint", async () => { const x = await p.get(`/nfts/${voucherId}`); return x.mintStatus === "MINTED" && x; });

  // The voucher, the published record and the chain must all agree.
  const { record, recordHash, canonical } = await p.get(`/vouchers/${v.tokenId}/record`);
  assert.equal(keccak256(toUtf8Bytes(canonical)), recordHash);
  assert.equal(await p.voucher.recordHashOf(v.tokenId), recordHash);
  assert.deepEqual(JSON.parse(canonical), record);
  assert.equal(await p.voucher.coinBalance(v.tokenId), BigInt(coins));
  assert.equal(record.coins, coins);
  assert.equal(record.totals.net, before - pack.coins, "record net must equal the real balance change from play");
  assert.equal(record.totals.won - record.totals.staked, record.totals.net);
  assert.equal(record.rounds.length, record.totals.rounds);
  assert.equal(record.totals.rounds, ROUNDS * games.length);
  assert.ok(!canonical.toLowerCase().includes(p.wallet.address.slice(2).toLowerCase()), "record must not contain the wallet");
  const meta = JSON.parse(Buffer.from((await p.voucher.uri(v.tokenId)).split(",")[1], "base64").toString());
  assert.match(meta.description, /no monetary value/i);
  // What was played is in the token's own metadata, on chain, and equals the record.
  const trait = Object.fromEntries(meta.attributes.map((a) => [a.trait_type, a.value]));
  assert.deepEqual([trait.Coins, trait["Rounds played"], trait["Coins staked"], trait["Coins won"], trait["Record hash"]], [coins, record.totals.rounds, record.totals.staked, record.totals.won, recordHash]);
  assert.deepEqual(trait["Games played"].split(", ").sort(), games.map((g) => GAME_NAMES[g]).sort());
  assert.equal(BigInt(await p.voucher.playSummaryOf(v.tokenId)) >> 224n, BigInt(record.totals.rounds));

  // Transfer to a second wallet, which redeems. Neither wallet ever holds gas money.
  const friend = new Player(`${name}-friend`);
  await (await p.voucher.safeTransferFrom(p.wallet.address, friend.wallet.address, v.tokenId, 1, "0x")).wait();
  await assert.rejects(p.voucher.redeem.staticCall(v.tokenId), "old owner must not redeem");
  await (await friend.voucher.redeem(v.tokenId)).wait();
  assert.equal(await credit.balanceOf(friend.wallet.address), BigInt(coins) * 10_000n);
  assert.equal(await p.voucher.statusOf(v.tokenId), 2n);
  await assert.rejects(friend.voucher.redeem.staticCall(v.tokenId), "double redeem must fail");
  return `${name.padEnd(12)} ${record.totals.rounds} rounds, staked ${record.totals.staked}, won ${record.totals.won}, cashed out ${coins}, redeemed`;
}

// The RPC proxy must not expose node-control methods.
for (const method of ["hardhat_setBalance", "evm_mine", "eth_sendTransaction", "eth_accounts", "debug_traceTransaction"]) {
  const r = await fetch(`${BASE}/rpc`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] }) });
  const j = await r.json().catch(() => ({}));
  assert.ok(!r.ok || j.error, `${method} must be refused`);
}

const t = Date.now();
const results = await Promise.allSettled([
  // Four players, not one per game: sign-in is limited to 10 requests a minute per address and each needs two.
  loop("cards", ["video-poker", "blackjack", "baccarat"]), loop("numbers", ["roulette", "keno", "derby"]), loop("slot", ["slot"]), loop("mixed", Object.keys(GAMES)),
]);
for (const r of results) console.log(r.status === "fulfilled" ? `PASS ${r.value}` : `FAIL ${r.reason.stack}`);
console.log(`${Math.round((Date.now() - t) / 1000)}s`);
provider.destroy();
process.exitCode = results.every((r) => r.status === "fulfilled") ? 0 : 1;
