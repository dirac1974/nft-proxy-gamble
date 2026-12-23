// Browser wallets against the real local stack, with stand-in extensions announced the way real ones are (EIP-6963).
// Each stand-in signs with a real key and follows the MetaMask behaviour that has caught us out:
//   * it starts on another network and doesn't know the demo's,
//   * an account is authorised per network, so signing right after adding one is refused (4100),
//   * a fresh NFT is "not owned" until the wallet has polled a new block.
// Every call is recorded, and the run fails if the demo asks a wallet for anything beyond the few calls it needs.
// The real MetaMask runs in metamask-loop.mjs.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const { Wallet, JsonRpcProvider, getBytes } = createRequire(path.join(here, "../../contracts/package.json"))("ethers");
const BASE = process.env.DEMO_URL ?? "http://localhost:3000";
const SHOTS = path.join(here, "shots-wallet");
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });
const DEMO = "0x7a69";
const ALLOWED = new Set(["eth_requestAccounts", "eth_accounts", "eth_chainId", "eth_getBlockByNumber", "wallet_switchEthereumChain", "wallet_addEthereumChain", "wallet_requestPermissions", "personal_sign", "eth_sendTransaction", "wallet_watchAsset"]);

const refuse = (code, message) => ({ error: { code, message } });

/** One extension. `reject` names a method the person will cancel next. */
class StandIn {
  constructor(name, rdns, { perNetwork = false } = {}) {
    Object.assign(this, { name, rdns, perNetwork });
    this.keys = [Wallet.createRandom(), Wallet.createRandom()];
    this.selected = 0; this.chain = "0x1"; this.networks = {}; this.authorised = new Set(); this.calls = []; this.reject = null; this.unseen = 2;
  }
  get address() { return this.keys[this.selected].address; }
  async handle({ method, params = [] }) {
    this.calls.push({ method, params, chain: this.chain });
    if (this.reject === method) { this.reject = null; return refuse(4001, "User rejected the request."); }
    const rpc = this.networks[this.chain];
    switch (method) {
      case "eth_chainId": return { result: this.chain };
      case "eth_accounts": return { result: this.authorised.size ? [this.address.toLowerCase()] : [] };
      case "eth_requestAccounts": if (!this.authorised.size) this.authorised.add(this.chain); return { result: [this.address.toLowerCase()] };
      case "wallet_requestPermissions": this.authorised.add(this.chain); return { result: [{ parentCapability: "eth_accounts" }] };
      case "wallet_switchEthereumChain":
        if (!this.networks[params[0].chainId]) return refuse(4902, "Unrecognized chain ID.");
        this.chain = params[0].chainId; return { result: null };
      case "wallet_addEthereumChain": this.networks[params[0].chainId] = params[0].rpcUrls[0]; this.chain = params[0].chainId; return { result: null };
      case "eth_getBlockByNumber": return { result: rpc ? await new JsonRpcProvider(rpc, 31337, { staticNetwork: true }).send(method, params) : { hash: `0x${"1".repeat(64)}` } };
      case "wallet_watchAsset": return this.unseen-- > 0 && params.type !== "ERC20" ? refuse(-32002, "Suggested NFT is not owned by the selected account") : { result: true };
      case "personal_sign":
        if (this.perNetwork && !this.authorised.has(this.chain)) return refuse(4100, "The requested account and/or method has not been authorized by the user.");
        assert.equal(params[1].toLowerCase(), this.address.toLowerCase());
        return { result: await this.keys[this.selected].signMessage(getBytes(params[0])) };
      case "eth_sendTransaction": {
        const [{ from, to, data, maxFeePerGas, maxPriorityFeePerGas, nonce }] = params;
        assert.ok(nonce !== undefined, "the chain's own transaction count is sent, for wallets that remember an earlier run");
        assert.equal(this.chain, DEMO, "transactions only ever go to the demo network");
        assert.equal(from.toLowerCase(), this.address.toLowerCase());
        const signer = this.keys[this.selected].connect(new JsonRpcProvider(rpc, 31337, { staticNetwork: true }));
        return { result: (await signer.sendTransaction({ to, data, maxFeePerGas, maxPriorityFeePerGas, nonce })).hash };
      }
      default: return refuse(4200, `Unsupported: ${method}`);
    }
  }
}

const ICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" rx="2" fill="#7084ff"/></svg>')}`;
/** Runs in the page: announces each extension and hands its calls to the stand-ins out here. */
function install({ list, icon }) {
  const providers = list.map(({ rdns, name, bad }) => {
    const listeners = {};
    const provider = {
      request: async (a) => { const r = await window.standIn(rdns, JSON.stringify(a)); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.result; },
      on: (e, f) => void (listeners[e] ??= []).push(f),
      removeListener: (e, f) => void (listeners[e] = (listeners[e] ?? []).filter((x) => x !== f)),
    };
    window[`emit:${rdns}`] = (e, v) => (listeners[e] ?? []).forEach((f) => f(v));
    return { info: { uuid: rdns, rdns, name, icon: bad ? "https://tracker.example/i.png" : icon }, provider };
  });
  const announce = () => providers.forEach((detail) => dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze(detail) })));
  addEventListener("eip6963:requestProvider", announce);
  announce();
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const started = Date.now();
const problems = [];
let shots = 0;

async function visitor(wallets, viewport) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("request", (r) => { if (!r.url().startsWith(BASE) && !/^(data|blob):/.test(r.url())) problems.push(`request left the demo: ${r.url()}`); });
  await page.exposeFunction("standIn", (rdns, a) => wallets.find((w) => w.rdns === rdns).handle(JSON.parse(a)));
  await page.addInitScript(install, { list: wallets.map(({ rdns, name, bad }) => ({ rdns, name, bad })), icon: ICON });
  const el = (t) => page.locator(`[data-testid="${t}"]:visible`).last();
  const v = {
    page, el, tap: (t) => el(t).click(), see: (t, timeout) => el(t).waitFor({ timeout }),
    shot: async (n) => { await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, `${String(++shots).padStart(2, "0")}-${n}.png`) }); },
    text: (s) => page.getByText(s).last().waitFor(),
  };
  await page.goto(BASE);
  await v.tap("age-yes"); await v.tap("onboarding-skip"); await v.tap("topbar-connect");
  return v;
}
async function licenceAndBuy(v) {
  for (const t of ["lobby-compliance", "compliance-age", "compliance-region-DEMO-A", "compliance-identity", "compliance-done", "buy-coins-button", "coin-pack-5000"]) await v.tap(t);
  await v.text("coins added");
}
async function cashOut(v) {
  for (const t of ["tab-wallet", "cashout-button", "cashout-confirm", "cashout-view-wallet"]) await v.tap(t);
  const row = v.page.locator('[data-testid^="voucher-open-"]:visible').first();
  await row.waitFor({ timeout: 45_000 });
  const token = (await row.getAttribute("data-testid")).replace("voucher-open-", "");
  await row.click();
  return token;
}
const did = (w, method) => w.calls.filter((c) => c.method === method).length;

// A wallet that behaves like MetaMask, beside a second one. Everything is cancelled once before it is allowed.
async function strictWallet() {
  const fox = new StandIn("Strict Wallet", "test.strict", { perNetwork: true }), other = new StandIn("Other <b>Wallet</b>", "test.other");
  other.bad = true; // its icon is on a remote server, which must not be loaded
  const v = await visitor([fox, other], { width: 1280, height: 900 });
  await v.see("wallet-test.strict"); await v.see("wallet-test.other");
  assert.equal(await v.page.locator("[data-testid='wallet-test.other'] img").count(), 0, "a remote icon is not used");
  await v.shot("two-wallets");
  for (const method of ["eth_requestAccounts", "wallet_addEthereumChain", "personal_sign"]) {
    fox.reject = method;
    await v.tap("wallet-test.strict");
    await v.text("You cancelled in your wallet");
    if (method === "personal_sign") await v.shot("cancelled");
  }
  assert.equal(await v.page.evaluate(() => localStorage.getItem("nfpg_jwt")), null, "cancelling never signs in");
  await v.tap("wallet-test.strict");
  await v.see("lobby-compliance");
  assert.ok(did(fox, "wallet_requestPermissions") >= 1, "asked again for the account on the new network");
  assert.equal(did(other, "eth_requestAccounts"), 0, "the wallet that wasn't chosen is left alone");
  await licenceAndBuy(v);
  const token = await cashOut(v);

  await v.tap(`watch-${token}`);
  for (const end = Date.now() + 15_000; did(fox, "wallet_watchAsset") < 3; await v.page.waitForTimeout(200)) assert.ok(Date.now() < end, "retries until the wallet has seen the mint");
  const asset = fox.calls.findLast((c) => c.method === "wallet_watchAsset").params;
  assert.deepEqual([asset.type, asset.options.tokenId], ["ERC1155", token]);

  fox.chain = "0x1"; // the person moved the wallet to another network in the meantime
  fox.reject = "eth_sendTransaction";
  await v.tap(`redeem-${token}`);
  await v.text("You cancelled in your wallet");
  await v.shot("redeem-cancelled");
  // Back later, after a reload: the session and the choice of wallet are remembered.
  await v.page.reload();
  await v.tap(`redeem-${token}`);
  await v.see("redeem-done");
  await v.shot("redeemed");

  await v.page.goto(BASE);
  await v.tap("tab-profile");
  await v.text("Strict Wallet");
  await v.tap("wallet-add-credit");
  await v.shot("profile");
  // Choosing another account in the wallet ends the session.
  fox.selected = 1;
  await v.page.evaluate((a) => window["emit:test.strict"]("accountsChanged", [a]), fox.address);
  await v.see("profile-connect");
  return [fox, other];
}

// A plainer wallet on a phone-sized screen. It has chain 31337 saved for some other project, and sends to a demo wallet.
async function savedNetwork() {
  const w = new StandIn("Plain Wallet", "test.plain");
  w.networks[DEMO] = `${BASE}/elsewhere`; // answers 404, so the block it reports is never one of ours
  w.handle = ((base) => async function (a) { if (a.method === "eth_getBlockByNumber" && this.networks[this.chain]?.endsWith("elsewhere")) { this.calls.push({ ...a, chain: this.chain }); return { result: { hash: `0x${"2".repeat(64)}` } }; } return base.call(this, a); })(w.handle);
  const v = await visitor([w], { width: 390, height: 844 });
  await v.see("wallet-test.plain");
  await v.shot("phone-size");
  await v.tap("wallet-test.plain");
  await v.see("lobby-compliance");
  assert.equal(w.networks[DEMO], `${BASE}/rpc`, "the saved network was pointed at this demo");
  await licenceAndBuy(v);
  const token = await cashOut(v);
  await v.tap(`transfer-${token}`);
  await v.el("transfer-address-input").fill(Wallet.createRandom().address);
  await v.tap("transfer-confirm");
  await v.see("transfer-done");
  return [w];
}

async function noWallet() {
  const v = await visitor([], { width: 390, height: 844 });
  await v.see("wallets-none");
  await v.see("create-demo-wallet");
  await v.shot("no-wallet");
  return [];
}

let code = 0;
const runs = await Promise.allSettled([strictWallet(), savedNetwork(), noWallet()]);
for (const r of runs) {
  if (r.status === "rejected") { console.log(`FAIL ${r.reason.stack.split("\n").slice(0, 6).join("\n     ")}`); code = 1; continue; }
  for (const w of r.value) {
    for (const c of w.calls) {
      if (!ALLOWED.has(c.method)) problems.push(`${w.name} was asked for ${c.method}`);
      if (c.method === "eth_sendTransaction" && c.chain !== DEMO) problems.push(`${w.name} was asked to send on chain ${c.chain}`);
    }
    console.log(`ok   ${w.name}: ${w.calls.length} calls, ${did(w, "eth_sendTransaction")} transactions requested`);
  }
}
if (code) for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: path.join(SHOTS, `${String(++shots).padStart(2, "0")}-FAILED.png`) });
for (const p of new Set(problems)) { console.log(`FAIL ${p}`); code = 1; }
await browser.close();
console.log(code ? "FAILED" : "PASS", `${Math.round((Date.now() - started) / 1000)}s`);
process.exit(code);
