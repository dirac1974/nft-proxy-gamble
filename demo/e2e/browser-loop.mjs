// The whole demo through the real web app in a real browser, against the real local stack.
// Three people at three screen sizes, side by side. Each plays every game, cashes out, verifies the record on the
// page and sends the voucher to the next person, who redeems it. Screenshots go to e2e/shots.
// EDGE=1 repeats it at the smallest and largest supported sizes with the system's reduced-motion setting on.
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { untilFreeGames } from "./free-games.mjs";

const BASE = process.env.DEMO_URL ?? "http://localhost:3000";
const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), process.env.EDGE === "1" ? "shots-edge" : "shots");
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

const EDGE = process.env.EDGE === "1";
const PEOPLE = EDGE ? [
  { name: "small-phone", viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: "landscape-tablet", viewport: { width: 1180, height: 820 }, hasTouch: true },
  { name: "large-desktop", viewport: { width: 1920, height: 1080 } },
] : [
  { name: "phone", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: "tablet", viewport: { width: 820, height: 1180 } },
  { name: "desktop", viewport: { width: 1440, height: 900 } },
];
const NOISE = [/^Failed to load resource/ /* the response listener reports these, with the server's reason */, /expo-av.*deprecated/i, /navigate.*deprecat/i, /"shadow\*" style props are deprecated/i, /pointerEvents is deprecated/i];

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });

class Person {
  constructor(cfg) { Object.assign(this, cfg); this.problems = []; this.count = { n: 0 }; this.staleSeeds = { n: 0 }; }
  async open() {
    const options = this;
    this.ctx = await browser.newContext({ viewport: options.viewport, hasTouch: options.hasTouch, isMobile: options.isMobile, deviceScaleFactor: options.deviceScaleFactor, reducedMotion: EDGE ? "reduce" : "no-preference" });
    await this.newPage();
    await this.page.goto(BASE);
  }
  async newPage() {
    const { problems } = this;
    this.page = await this.ctx.newPage();
    this.page.setDefaultTimeout(20_000);
    this.page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
    this.page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !NOISE.some((r) => r.test(m.text()))) problems.push(`console ${m.type()}: ${m.text().slice(0, 300)}`); });
    this.page.on("response", async (r) => {
      if (r.status() < 400) return;
      const code = await r.json().then((b) => b.code ?? b.error?.code ?? JSON.stringify(b).slice(0, 120), () => "no JSON");
      // Two tabs share one seed chain, so one can find its commitment already used. The app must refetch and carry on.
      if (r.status() === 409 && code === "SEED_COMMITMENT_STALE") this.staleSeeds.n++;
      else problems.push(`HTTP ${r.status()} ${code} ${new URL(r.url()).pathname}`);
    });
    this.page.on("request", (r) => { if (!r.url().startsWith(BASE) && !/^(data|blob):/.test(r.url())) problems.push(`request left the demo: ${r.url()}`); });
  }
  // A second tab signed in to the same account.
  async tab() { const t = Object.create(this); await t.newPage(); return t; }
  // Screens stay mounted under others in React Navigation, so always act on the visible copy.
  el(id) { return this.page.locator(`[data-testid="${id}"]:visible`).last(); }
  async tap(id, opts) { await this.el(id).click(opts); }
  async see(id, timeout) { await this.el(id).waitFor({ state: "visible", timeout }); return this.el(id); }
  async visible(id, ms = 1500) { return this.el(id).waitFor({ state: "visible", timeout: ms }).then(() => true, () => false); }
  /** Waits until one of these is on screen and usable, and says which. Earlier names win. */
  async firstEnabled(...ids) {
    const usable = (id) => `[data-testid="${id}"]:not([aria-disabled="true"]):visible`;
    await this.page.locator(ids.map(usable).join(", ")).first().waitFor();
    for (const id of ids) if (await this.page.locator(usable(id)).count()) return id;
    return this.firstEnabled(...ids);
  }
  async shot(label) { await this.page.waitForTimeout(350); await this.page.screenshot({ path: path.join(SHOTS, `${this.name}-${String(++this.count.n).padStart(2, "0")}-${label}.png`) }); }
  async lobby() { await this.page.goto(BASE); await this.see("lobby-scroll"); }

  async start() {
    await this.open();
    await this.shot("age");
    await this.tap("age-yes");
    if (await this.visible("onboarding-skip")) { await this.shot("onboarding"); await this.tap("onboarding-skip"); }
    await this.see("demo-ribbon");
    await this.tap("topbar-connect");
    await this.shot("create-wallet");
    await this.tap("create-demo-wallet");
    await this.see("lobby-compliance");
    await this.shot("lobby");
    await this.tap("lobby-compliance");
    await this.tap("compliance-age");
    await this.tap("compliance-region-DEMO-X");
    await this.see("compliance-region-blocked");
    await this.shot("unlicensed-region");
    await this.tap("compliance-region-DEMO-A");
    await this.tap("compliance-identity");
    await this.tap("compliance-done");
    await this.tap("buy-coins-button");
    await this.shot("buy");
    await this.tap("coin-pack-5000");
    await this.page.waitForFunction(() => /5,?000/.test([...document.querySelectorAll('[data-testid="balance-amount"]')].map((e) => e.textContent).join()), null, { timeout: 20_000 });
  }

  async open_(tile) { await this.lobby(); await this.tap(tile); }

  // Two tabs at once, so the account's shared seed chain and balance are contested as well.
  async play() {
    const second = await this.tab();
    await Promise.all([this.playCards(), second.playNumbers()]);
    await second.noOverflow();
    await second.page.close();
  }
  async playCards() {
    await this.open_("featured-slot");
    await this.see("slot-spin");
    await untilFreeGames(this.page);
    for (let i = 0; i < 2; i++) { await this.spinSlot(); }
    await this.shot("slot");
    if (process.env.FREE_GAMES === "1") return; // the repeated spins use up this player's request limit
    // A slot that is only a folder. Its features come up at random, so skip through whatever this spin brings.
    await this.open_("tile-studio-tidepool_treasure");
    await this.tap("slot-spin");
    await this.page.waitForTimeout(2500);
    await this.shot("studio-slot");
    await this.el("studio-skip").click({ timeout: 1000 }).catch(() => {}); // off when there was no feature
    await this.see("studio-net", 60_000);
    await this.closeBigWin();
    await this.page.getByText("Fairness verified").last().waitFor();
    await this.tap("game-info");
    await this.see("studio-rules");
    await this.shot("studio-rules");
    await this.open_("tile-video-poker");
    await this.shot("video-poker-menu");
    // One of each way to play. The device's own check of the hand must pass every time.
    for (const [mode, lines, game] of [["hands", 1, "jacks-or-better"], ["hands", 25, "deuces-wild"], ["reel", 20, "double-joker"], ["times", 5, "triple-double-bonus"], ["carry", 10, "bonus-poker"]]) {
      await this.tap(`poker-mode-${mode}`);
      await this.tap(`poker-lines-${lines}`);
      await this.tap(`poker-game-${game}`);
      await this.tap("deal-button");
      await this.see("draw-button");
      await this.tap("card-0"); await this.tap("card-3");
      await this.shot(`poker-${mode}-${lines}`);
      await this.tap("draw-button");
      await this.page.locator('[data-testid="line-count"]:not([aria-disabled="true"]):visible').waitFor();
      await this.page.getByText("Fairness verified").last().waitFor();
      await this.closeBigWin();
      await this.noOverflow();
      await this.shot(`poker-${mode}-${lines}-result`);
      await this.tap("game-back");
      await this.see("poker-menu");
    }
    await this.open_("tile-blackjack");
    await this.tap("chip-25");
    await this.tap("bj-deal");
    // A hand may offer insurance, may give the player a turn, or may settle at once on a blackjack.
    for (let next = ""; next !== "bj-result-0";) {
      next = await this.firstEnabled("bj-result-0", "bj-insurance-no", "bj-stand");
      if (next === "bj-result-0") break;
      if (next === "bj-stand") await this.shot("blackjack");
      await this.tap(next);
      await this.page.waitForFunction((id) => { const e = [...document.querySelectorAll(`[data-testid="${id}"]`)].pop(); return !e || !e.offsetParent || e.getAttribute("aria-disabled") === "true"; }, next);
    }
    await this.shot("blackjack-result");
    await this.open_("tile-baccarat");
    await this.tap("chip-25");
    await this.tap("baccarat-bet-banker");
    await this.tap("baccarat-bet-tie");
    await this.shot("baccarat");
    await this.tap("baccarat-deal");
    await this.see("baccarat-net");
    await this.closeBigWin();
    await this.shot("baccarat-result");
  }
  async playNumbers() {
    await this.open_("tile-roulette");
    await this.tap("bet-number-17");
    await this.shot("roulette");
    await this.tap("roulette-spin");
    await this.see("roulette-net");
    await this.shot("roulette-result");
    for (const [tile, label] of [["tile-keno", "keno"], ["tile-keno-quad", "keno-quad"]]) {
      await this.open_(tile);
      if (await this.visible("keno-coach-skip")) await this.tap("keno-coach-skip");
      await this.tap((await this.visible("keno-qp-all", 800)) ? "keno-qp-all" : "keno-qp");
      await this.tap("keno-play");
      await this.see("keno-result-banner");
      await this.shot(label);
    }
    await this.open_("tile-derby");
    await this.tap("derby-bet-win-1");
    await this.shot("derby");
    await this.tap("derby-kind-quinella");
    await this.tap("derby-bet-quinella-1-2");
    await this.shot("derby-quinella");
    await this.tap("derby-kind-exacta");
    await this.tap("derby-bet-exacta-2-1");
    await this.tap("derby-start");
    await this.page.waitForTimeout(3500);
    await this.shot("derby-racing");
    await this.see("derby-result");
    await this.closeBigWin();
    await this.shot("derby-result");
    await this.tap("derby-next");
  }
  /** A win of five times the bet opens a notice over the table. It closes on a tap, or by itself. */
  async closeBigWin() {
    const notice = this.page.getByText("Tap to continue").last();
    if (!(await notice.waitFor({ timeout: 1200 }).then(() => true, () => false))) return;
    await notice.click({ timeout: 2000 }).catch(() => {});
    await notice.waitFor({ state: "hidden" });
  }
  // Big wins hold the screen until tapped: once to end the count-up, once more to carry on. Tap them away until `id` is usable.
  async pastBigWin(id, ms = 30_000) {
    const usable = this.page.locator(`[data-testid="${id}"]:not([aria-disabled="true"]):visible`).last();
    for (const end = Date.now() + ms; Date.now() < end; await this.page.waitForTimeout(200)) {
      if (await this.el("slot-bigwin").isVisible()) await this.tap("slot-bigwin", { timeout: 2000 }).catch(() => {}); // may be fading out
      else if (await usable.isVisible()) return;
    }
    throw new Error(`${id} did not become usable within ${ms / 1000}s`);
  }
  async spinSlot() {
    const done = this.page.waitForResponse((r) => r.url().endsWith("/slots/spin") && r.request().method() === "POST", { timeout: process.env.FREE_GAMES === "1" ? 240_000 : 20_000 });
    await this.tap("slot-spin");
    const { feature } = await (await done).json();
    if (feature?.triggered) {
      await this.pastBigWin(`slot-option-${feature.defaultOption}`);
      await this.tap(`slot-option-${feature.defaultOption}`);
      await this.pastBigWin("slot-fg-outro", 150_000); // retriggers can make the free games long
      await this.shot("free-games");
      await this.tap("slot-fg-outro");
    }
    await this.pastBigWin("slot-spin");
    await this.page.waitForTimeout(400);
  }

  async cashOut() {
    await this.lobby();
    await this.tap("tab-wallet");
    this.address = await this.page.evaluate(() => Object.values(localStorage).join().match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/)?.[0]);
    assert.ok(this.address, "the demo wallet has an address");
    await this.tap("cashout-button");
    await this.see("cashout-path");
    await this.shot("cash-out");
    await this.tap("cashout-confirm");
    await this.tap("cashout-view-wallet");
    const row = this.page.locator('[data-testid^="voucher-open-"]:visible').first();
    await row.waitFor({ timeout: 45_000 });
    this.token = (await row.getAttribute("data-testid")).replace("voucher-open-", "");
    await this.shot("wallet");
    await row.click();
    await this.tap("verify-record");
    await this.see("verify-result-ok");
    await this.shot("voucher-verified");
  }

  async sendTo(other) {
    await this.tap(`transfer-${this.token}`);
    await this.el("transfer-address-input").fill(other.address);
    await this.shot("transfer");
    await this.tap("transfer-confirm");
    await this.see("transfer-done");
    await this.shot("transfer-done");
  }
  async redeemReceived(token) {
    await this.lobby();
    await this.tap("tab-wallet");
    await this.tap(`voucher-open-${token}`, { timeout: 45_000 });
    await this.tap(`redeem-${token}`);
    if (await this.visible("confirm-yes", 1500)) await this.tap("confirm-yes");
    await this.see("redeem-done");
    await this.shot("redeemed");
    await this.lobby();
    await this.tap("tab-profile");
    await this.shot("profile");
  }
  async noOverflow() {
    const wide = await this.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(wide <= 1, `${this.name}: page scrolls sideways by ${wide}px`);
  }
}

const t = Date.now();
const people = PEOPLE.map((p) => new Person(p));
const step = async (label, fn) => {
  const r = await Promise.allSettled(people.map(fn));
  const bad = r.flatMap((x, i) => (x.status === "rejected" ? [[people[i], x.reason]] : []));
  for (const [p, e] of bad) { await p.shot(`FAILED-${label}`).catch(() => {}); console.log(`FAIL ${p.name} at ${label}: ${String(e.message).split("\n").slice(0, 6).join("\n     ")}`); }
  if (bad.length) throw new Error(`${label} failed`);
  console.log(`ok   ${label} (${Math.round((Date.now() - t) / 1000)}s)`);
};
let code = 0;
try {
  await step("sign up, licence checks, buy", (p) => p.start());
  await step("play all games", async (p) => { await p.play(); await p.noOverflow(); });
  await step("cash out and verify", (p) => p.cashOut());
  await step("send voucher", (p, i) => p.sendTo(people[(i + 1) % people.length]));
  await step("redeem received voucher", (p, i) => p.redeemReceived(people[(i + people.length - 1) % people.length].token));
  for (const p of people) for (const x of new Set(p.problems)) { console.log(`FAIL ${p.name}: ${x}`); code = 1; }
} catch (e) { console.log(e.message); code = 1; for (const p of people) for (const x of new Set(p.problems)) console.log(`note ${p.name}: ${x}`); }
await browser.close();
console.log(`stale seed commitments recovered from: ${people.reduce((n, p) => n + p.staleSeeds.n, 0)}`);
console.log(code ? "FAILED" : "PASS", `${Math.round((Date.now() - t) / 1000)}s`);
process.exit(code);
