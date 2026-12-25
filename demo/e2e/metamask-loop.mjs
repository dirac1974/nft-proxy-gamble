// The demo with the real MetaMask extension. Run by hand: MetaMask changes its screens too often for CI, where
// wallet-loop.mjs covers the same calls with stand-in wallets.
//
//   1. Unzip metamask-chrome-<version>.zip from https://github.com/MetaMask/metamask-extension/releases
//   2. npx playwright-core install chromium     (branded Chrome no longer loads unpacked extensions)
//   3. npm start, then: METAMASK=<unzipped folder> npm run test:metamask
//
// It makes a throwaway wallet in a temporary browser profile and never touches your own browser. Finishing MetaMask's
// setup accepts its terms of use. KEEP=<folder> keeps the profile, and a second run then reuses it: restart the demo in
// between to check a wallet that remembers an earlier chain.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const { Wallet } = createRequire(path.join(here, "../../contracts/package.json"))("ethers");
const BASE = process.env.DEMO_URL ?? "http://localhost:3000";
const EXT = process.env.METAMASK && path.resolve(process.env.METAMASK);
assert.ok(EXT && existsSync(path.join(EXT, "manifest.json")), "Set METAMASK to the unzipped extension folder");
const SHOTS = path.join(here, "shots-metamask");
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });
const PASSWORD = "throwaway-demo-password";
const profile = process.env.KEEP ?? mkdtempSync(path.join(os.tmpdir(), "demo-metamask-"));
const returning = existsSync(path.join(profile, "Default"));

const started = Date.now();
const say = (m) => console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(3)}s ${m}`);
const ctx = await chromium.launchPersistentContext(profile, {
  channel: "chromium", headless: true, viewport: { width: 1200, height: 900 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let shots = 0;
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, `${String(++shots).padStart(2, "0")}-${name}.png`) }).catch(() => {});
const id = (p, t) => p.locator(`[data-testid="${t}"]:visible`).last();

// ---- MetaMask ----
const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
const extension = `chrome-extension://${new URL(worker.url()).host}`;
const home = await ctx.newPage();
home.setDefaultTimeout(8000);

async function setUp() {
  await home.goto(`${extension}/home.html`);
  if (returning) {
    await home.locator('input[type="password"]').fill(PASSWORD);
    await home.keyboard.press("Enter");
    return void (await id(home, "account-menu-icon").waitFor());
  }
  await id(home, "onboarding-import-wallet").click();
  await id(home, "onboarding-import-with-srp-button").click();
  await home.getByRole("textbox").first().click();
  await home.keyboard.type(Wallet.createRandom().mnemonic.phrase, { delay: 4 });
  await home.keyboard.press("Tab");
  await id(home, "import-srp-confirm").click();
  await id(home, "create-password-new-input").fill(PASSWORD);
  await id(home, "create-password-confirm-input").fill(PASSWORD);
  await home.locator('input[type="checkbox"]').click({ force: true });
  await id(home, "create-password-submit").click();
  await id(home, "passkey-maybe-later-button").click({ timeout: 5000 }).catch(() => {});
  await id(home, "metametrics-i-agree").waitFor();
  for (const box of await home.locator('input[type="checkbox"]:checked').all()) await box.click({ force: true }); // no usage data
  await id(home, "metametrics-i-agree").click();
  await id(home, "onboarding-complete-done").click();
  await sleep(1500);
}

// MetaMask opens its popup itself only after a real click, so an automated browser has to open it.
const panels = () => ctx.pages().filter((x) => /sidepanel|notification/.test(x.url()));
async function openPanel() {
  const p = ctx.pages().find((x) => x.url().includes("notification.html")) ?? (await ctx.newPage());
  await p.goto(`${extension}/notification.html`).catch(() => {});
  await sleep(1200);
}

const YES = ["confirm-btn", "confirm-footer-button", "confirmation-submit-button", "page-container-footer-next"];
const NO = ["cancel-btn", "confirm-footer-cancel-button", "confirmation-cancel-button", "page-container-footer-cancel"];
/** Answers whatever MetaMask asks until `done` is on the page. Returns the text of each request. */
async function answer(label, done, { say: verdict = YES, ms = 30_000 } = {}) {
  const asked = [];
  let quiet = Date.now();
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    if (await done(asked).catch(() => false)) return asked;
    for (const p of panels()) {
      const button = p.locator(verdict.map((t) => `[data-testid="${t}"]:visible`).join(",")).first();
      if (!(await button.isVisible().catch(() => false)) || !(await button.isEnabled().catch(() => false))) continue;
      const text = (await p.locator("body").innerText().catch(() => "")).replace(/\s*\n\s*/g, " | ");
      if (text && text !== asked.at(-1)) { asked.push(text); say(`  MetaMask: ${text.slice(0, 420)}`); await shot(p, `${label}-asks`); }
      await button.click({ timeout: 1500 }).catch(() => {});
      await sleep(500);
      quiet = Date.now();
    }
    if (Date.now() - quiet > 1200) { await openPanel(); quiet = Date.now(); }
  }
  for (const p of ctx.pages()) await shot(p, `TIMEOUT-${label}`);
  throw new Error(`${label}: timed out`);
}

// ---- The demo ----
let code = 0;
const problems = [];
try {
  await setUp();
  say(returning ? "MetaMask unlocked" : "MetaMask set up with a throwaway wallet");
  const page = await ctx.newPage();
  page.setDefaultTimeout(10_000);
  // Print every call MetaMask refuses, with its own reason: the page only shows a friendly version.
  await page.addInitScript(() => addEventListener("eip6963:announceProvider", ({ detail: { provider } }) => {
    if (Object.hasOwn(provider, "watched")) return;
    const send = provider.request.bind(provider);
    Object.defineProperty(provider, "watched", { value: true });
    Object.defineProperty(provider, "request", { value: (a) => send(a).catch((e) => { console.info(`refused ${a.method}: ${e.code} ${e.message} ${JSON.stringify(e.data ?? "")}`); throw e; }) });
  }, true));
  page.on("console", (m) => { if (m.text().startsWith("refused ")) say(`  ${m.text().slice(0, 500)}`); });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("response", (r) => { if (r.url().startsWith(BASE) && r.status() >= 400 && !(returning && r.status() === 401)) problems.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`); });
  const el = (t) => id(page, t), tap = (t) => el(t).click(), on = (t) => () => el(t).isVisible();
  await page.goto(BASE);
  await el("lobby-scroll").or(el("age-yes")).first().waitFor();
  if (await el("age-yes").isVisible()) { await tap("age-yes"); await tap("onboarding-skip"); }
  if (await el("topbar-connect").waitFor({ timeout: 3000 }).then(() => true, () => false)) {
    await tap("topbar-connect");
    await shot(page, "choose-wallet");
    await tap("wallet-io.metamask");
    await answer("connect", async () => { if (await el("wallet-error").isVisible()) throw Object.assign(new Error(), { stop: true }); return el("lobby-compliance").isVisible(); }).catch(async (e) => {
      throw new Error(`${e.message} ${await el("wallet-error").innerText().catch(() => "")}`);
    });
  }
  say("signed in with MetaMask");
  if (await el("lobby-compliance").isVisible()) { await tap("lobby-compliance"); await tap("compliance-age"); await tap("compliance-region-DEMO-A"); await tap("compliance-identity"); await tap("compliance-done"); }
  const buy = async () => { await page.goto(BASE); await tap("buy-coins-button"); await tap("coin-pack-5000"); await page.getByText("coins added").waitFor(); };
  const cashOut = async (not) => {
    await page.goto(BASE); await tap("tab-wallet"); await tap("cashout-button"); await tap("cashout-confirm"); await tap("cashout-view-wallet");
    const row = page.locator(`[data-testid^="voucher-open-"]:not([data-testid="voucher-open-${not}"]):visible`).first();
    await row.waitFor({ timeout: 45_000 });
    const token = (await row.getAttribute("data-testid")).replace("voucher-open-", "");
    await row.click(); await tap("verify-record"); await el("verify-result-ok").waitFor();
    return token;
  };
  await buy();
  say("bought coins");
  await page.goto(BASE); await tap("tile-baccarat"); await tap("chip-25"); await tap("baccarat-bet-banker"); await tap("baccarat-deal"); await el("baccarat-net").waitFor();
  say("played a hand");
  const first = await cashOut();
  say(`played, cashed out and verified voucher ${first}`);

  await tap(`watch-${first}`);
  const [asked] = await answer("show-nft", nothingLeft(), { ms: 40_000 });
  assert.match(asked ?? "", /NFT|voucher/i, "MetaMask offers to add the NFT");
  say("MetaMask lists the voucher");

  await tap(`redeem-${first}`);
  await answer("cancel-redeem", async () => page.getByText("You cancelled in your wallet").isVisible(), { say: NO });
  await shot(page, "cancelled");
  say("cancelled in MetaMask: the voucher is unchanged");
  await page.getByText("Try again").last().click();
  await answer("redeem", on("redeem-done"));
  await shot(page, "redeemed");
  say("redeemed through MetaMask");

  await buy();
  const second = await cashOut(first);
  await tap(`transfer-${second}`);
  await el("transfer-address-input").fill(Wallet.createRandom().address);
  await tap("transfer-confirm");
  await answer("send", on("transfer-done"));
  say("sent a voucher through MetaMask");

  await page.goto(BASE); await tap("tab-profile"); await tap("wallet-add-credit");
  await answer("show-credits", nothingLeft(), { ms: 15_000 });
  await shot(page, "profile");
  await home.goto(`${extension}/home.html`); await sleep(2500); await shot(home, "metamask-tokens");
  await home.getByRole("tab", { name: "NFTs" }).click(); await sleep(2000); await shot(home, "metamask-nfts");
  say(`MetaMask home: ${(await home.locator("body").innerText()).replace(/\s*\n\s*/g, " | ").slice(-300)}`);
} catch (e) {
  console.log(`FAIL ${e.message}`); code = 1;
  for (const p of ctx.pages()) await shot(p, "FAILED");
}
/** For requests that leave no trace on the page: done when MetaMask, opened afresh, has nothing more to ask. */
function nothingLeft() {
  return async (asked) => {
    if (!asked.length) return false;
    await openPanel();
    for (const p of panels()) if (await p.locator(YES.map((t) => `[data-testid="${t}"]:visible`).join(",")).count()) return false;
    return true;
  };
}
for (const p of new Set(problems)) { console.log(`FAIL ${p}`); code = 1; }
await ctx.close();
if (!process.env.KEEP) rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
say(code ? "FAILED" : "PASS");
process.exit(code);
