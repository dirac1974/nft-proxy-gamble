// Slot game folders: check one, add one, or refresh the app's copy of the engine. Run through `npm run slots` in demo/.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { randomInt } from "crypto";
import path from "path";
import { loadSlotFolder } from "../src/slotgames/library.js";
import { playSlot, UnsupportedSlotGame } from "../src/slotgames/engine.js";

const ROOT = path.resolve(__dirname, "../..");
const ENGINE = path.join(ROOT, "backend/src/slotgames/engine.ts");
const COPY = path.join(ROOT, "mobile/src/services/slotGameEngine.ts");
const [command, folder, ...rest] = process.argv.slice(2);
const pct = (x: number) => `${(x * 100).toFixed(3)}%`;
const oneIn = (p: number) => (p > 0 ? `1 in ${Math.round(1 / p)} spins` : "never");

function check(dir: string) {
  const s = loadSlotFolder(dir);
  console.log(`${s.title} (${s.id}): ${s.game.reels.length}x${s.game.rows}, ${s.game.lines.length} lines, bets ${s.game.bets.map((b) => b.credits).join("/")}`);
  console.log(`  exact return   ${pct(s.math.rtp)}  (lines ${pct(s.math.parts.lines)}, free games ${pct(s.math.parts.free)}, hold and spin ${pct(s.math.parts.hold)}, rising tide ${pct(s.math.parts.tide)}), before the ${s.game.maxWinX}x maximum win`);
  console.log(`  free games     ${oneIn(s.math.freeChance)}\n  hold and spin  ${oneIn(s.math.holdChance)}\n  rising tide    ${oneIn(s.math.tideChance)}`);
  for (const [name, p] of Object.entries(s.math.tidePrizes)) console.log(`    ${name.toLowerCase().padEnd(13)}${oneIn(p)}`);
  const n = 400_000;
  const bet = s.game.bets[0]!.credits;
  let sum = 0, squares = 0, capped = 0, top = 0;
  for (let i = 0; i < n; i++) {
    const r = playSlot(s.game, bet, (_label, k) => randomInt(k));
    const x = r.uncapped / bet;
    sum += x;
    squares += x * x;
    top = Math.max(top, x);
    if (r.total < r.uncapped) capped++;
  }
  const mean = sum / n;
  const error = Math.sqrt((squares / n - mean * mean) / n);
  const z = (mean - s.math.rtp) / error;
  console.log(`  ${n.toLocaleString("en")} spins  ${pct(mean)} +/- ${pct(error)}, ${z.toFixed(1)} standard errors from exact; best ${top.toFixed(0)}x; ${capped} capped`);
  const missing = [...s.game.symbols.map((x) => `sym_${x.toLowerCase()}`), "background_9x16"].filter((a) => !s.art.has(a));
  if (missing.length) console.log(`  no art for     ${missing.join(", ")} (the app shows the symbol's name instead)`);
  if (Math.abs(z) > 4) throw new Error("the simulation disagrees with the exact return");
  if (s.math.rtp > 1) throw new Error(`it pays back ${pct(s.math.rtp)}, more than is staked`);
  return s;
}

function main() {
  if (command === "sync") {
    copyFileSync(ENGINE, COPY);
    return console.log("The app's copy of the slot engine is up to date.");
  }
  if ((command !== "check" && command !== "add") || !folder) throw new Error("Usage: npm run slots -- check <folder> | add <folder> [--public] | sync");
  const dir = path.resolve(process.env.INIT_CWD ?? process.cwd(), folder);
  if (!existsSync(path.join(dir, "game.json"))) throw new Error(`${dir} has no game.json`);
  const s = check(dir);
  if (command === "check") return;
  // Only what the app needs: a studio folder also holds evidence, sources and licences.
  const target = path.join(ROOT, rest.includes("--public") ? "games" : "games-local", s.id);
  if (existsSync(target)) throw new Error(`${target} already exists. Delete it first to replace the game.`);
  mkdirSync(path.join(target, "art"), { recursive: true });
  const assets = [...s.art].map(([id, a]) => {
    const file = `art/${id}${path.extname(a.file).toLowerCase()}`;
    cpSync(a.file, path.join(target, file));
    const symbol = s.game.symbols.find((x) => `sym_${x.toLowerCase()}` === id);
    return { id, file, ...(symbol && s.names[symbol] ? { extras: { motif: s.names[symbol] } } : {}) };
  });
  const json = (name: string, v: unknown) => writeFileSync(path.join(target, name), `${JSON.stringify(v, null, 2)}\n`);
  json("game.json", { schema: "game_manifest.v2", game_id: s.id, title: s.title, packaging_version: String((JSON.parse(readFileSync(path.join(dir, "game.json"), "utf8")) as { packaging_version?: string }).packaging_version ?? "0"), paths: { config: "game_config.json", art_set: "art_set.json" } });
  json("art_set.json", { schema: "art_set.v1", palette: s.palette, assets });
  writeFileSync(path.join(target, "game_config.json"), s.configText);
  console.log(`Added to ${path.relative(ROOT, target)}. Restart the demo to play it.${rest.includes("--public") ? "" : " Git ignores that folder, so the game stays on this computer."}`);
}

try {
  main();
} catch (e) {
  if (e instanceof UnsupportedSlotGame) console.error(`This game uses rules the app cannot play:\n  - ${e.reasons.join("\n  - ")}`);
  else console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
