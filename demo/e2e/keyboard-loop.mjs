// The web app with no mouse or touch: sign up, licence checks, buy, spin, play the tables and the derby, and cash out using only
// Tab, Shift+Tab, Enter, Space and Escape. Every control on the way must be reachable and show a visible focus ring.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { untilFreeGames } from "./free-games.mjs";
const BASE = process.env.DEMO_URL ?? "http://localhost:3000";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
const noRing = new Set();
const focused = () => page.evaluate(() => {
  const e = document.activeElement; if (!e || e === document.body) return null;
  const s = getComputedStyle(e), r = e.getBoundingClientRect();
  return { id: e.dataset.testid ?? "", label: e.getAttribute("aria-label") ?? e.textContent?.slice(0, 40), ring: (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none", seen: r.width > 0 && r.bottom > 0 && r.top < innerHeight };
});
// Tab until the wanted control has focus, then press a key on it.
async function go(id, key = "Enter", max = 140) {
  await page.locator(`[data-testid="${id}"]:visible`).last().waitFor({ timeout: 20_000 });
  const trail = [];
  for (let i = 0; i < max; i++) {
    const f = await focused();
    if (f?.id === id) { assert.ok(f.seen, `${id} has focus but is off screen`); if (!f.ring) noRing.add(id); if (key) await page.keyboard.press(key); return; }
    trail.push(f?.id || f?.label || "-");
    await page.keyboard.press("Tab");
  }
  throw new Error(`${id} cannot be reached with Tab. Last stops: ${trail.slice(-12).join(" > ")}`);
}
const enabled = (id) => page.locator(`[data-testid="${id}"]:not([aria-disabled="true"]):visible`).last().waitFor({ timeout: 25_000 });
const t = Date.now(); let code = 0;
try {
  await page.goto(BASE);
  for (const id of ["age-yes", "onboarding-skip", "topbar-connect", "create-demo-wallet", "lobby-compliance"]) await go(id);
  // Choose a region while the age check is still being saved: a quick press must not be dropped.
  await page.route("**/compliance/simulate", async (r) => { await new Promise((ok) => setTimeout(ok, 500)); await r.continue(); });
  await go("compliance-region-DEMO-A", null);
  await page.evaluate(() => document.querySelector('[data-testid="compliance-age"]').click());
  await page.waitForTimeout(100);
  await page.keyboard.press("Enter");
  await page.locator('[data-testid="compliance-step-region"]:visible', { hasText: "Passed" }).waitFor({ timeout: 8000 });
  for (const id of ["compliance-identity", "compliance-done"]) await go(id);
  // An open sheet keeps the focus, and on a slow machine it is still closing when the Tab presses run out.
  await page.locator('[data-testid="compliance-done"]:visible').waitFor({ state: "hidden", timeout: 10_000 });
  await go("buy-coins-button");
  await page.locator('[data-testid="coin-pack-5000"]:visible').waitFor();
  // The sheet takes keys once its opening animation has finished, which a slow machine stretches.
  for (let i = 0; ; i++) {
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    if (await page.locator('[data-testid="coin-pack-5000"]:visible').waitFor({ state: "hidden", timeout: 800 }).then(() => true, () => false)) break;
    assert.ok(i < 8, "Escape does not close the buy sheet");
  }
  await go("buy-coins-button"); await go("coin-pack-5000");
  await page.waitForFunction(() => /5,?000/.test([...document.querySelectorAll('[data-testid="balance-amount"]')].map((e) => e.textContent).join()));
  console.log("ok   sign up, checks, Escape closes a sheet, buy");
  await go("featured-slot"); await enabled("slot-spin"); await untilFreeGames(page);
  const spun = page.waitForResponse((r) => r.url().endsWith("/slots/spin") && r.request().method() === "POST", { timeout: process.env.FREE_GAMES === "1" ? 240_000 : 20_000 });
  await go("slot-spin", "Space");
  const { feature } = await (await spun).json();
  if (feature?.triggered) {
    // A big win on the spin itself comes before the choice of free games.
    const shown = (id) => page.locator(`[data-testid="${id}"]:visible`).last().isVisible();
    const pastBigWin = async (id) => {
      for (const end = Date.now() + 150_000; Date.now() < end; await page.waitForTimeout(500)) { if (await shown("slot-bigwin")) await go("slot-bigwin"); else if (await shown(id)) return go(id); }
      throw new Error(`${id} did not appear`);
    };
    await pastBigWin(`slot-option-${feature.defaultOption}`);
    await pastBigWin("slot-fg-outro");
    console.log("ok   free games");
  }
  await page.getByText("Fairness verified").last().waitFor({ timeout: 30_000 });
  console.log("ok   slot");
  await page.goto(BASE); await go("tile-roulette"); await go("bet-number-17"); await go("roulette-spin");
  await page.locator('[data-testid="roulette-net"]:visible').waitFor({ timeout: 30_000 });
  console.log("ok   roulette");
  await page.goto(BASE); await go("tile-baccarat"); await go("baccarat-bet-player"); await go("baccarat-deal");
  await page.locator('[data-testid="baccarat-net"]:visible').waitFor({ timeout: 30_000 });
  await page.goto(BASE); await go("tile-derby"); await enabled("derby-bet-win-3"); await go("derby-bet-win-3"); await go("derby-start");
  await page.locator('[data-testid="derby-net"]:visible').waitFor({ timeout: 30_000 });
  console.log("ok   baccarat, derby");
  await page.goto(BASE); await go("tile-video-poker"); await go("poker-lines-3"); await go("poker-game-bonus-poker"); await go("deal-button"); await enabled("hold-1"); await go("hold-1", "Space");
  await page.keyboard.press("3"); // keys 1 to 5 hold as well
  await page.locator('[data-testid="draw-button"][aria-label="Draw, holding 2 cards"]:visible').waitFor({ timeout: 10_000 });
  await go("draw-button"); await page.getByText("Fairness verified").last().waitFor({ timeout: 30_000 });
  console.log("ok   video poker");
  await page.goto(BASE); await go("tab-wallet"); await go("cashout-button"); await go("cashout-confirm"); await go("cashout-view-wallet");
  await page.locator('[data-testid^="voucher-open-"]:visible').first().waitFor({ timeout: 45_000 });
  console.log("ok   cash out");
  if (noRing.size) throw new Error(`No visible focus ring on: ${[...noRing].join(", ")}`);
} catch (e) { code = 1; console.log(`FAIL ${String(e.message).split("\n").slice(0, 4).join("\n     ")}`); await page.screenshot({ path: "e2e/shots/keyboard-FAILED.png" }).catch(() => {}); }
await browser.close();
console.log(code ? "FAILED" : "PASS", `${Math.round((Date.now() - t) / 1000)}s`);
process.exit(code);
