import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { lineAward, playSlot, readSlotGame, slotMath, UnsupportedSlotGame, type Draw } from "../../src/slotgames/engine.js";
import { GAME_FOLDERS, loadSlotFolder, loadSlotLibrary, resolveSlot } from "../../src/slotgames/library.js";

const FOLDER = path.join(GAME_FOLDERS[0]!, "tidepool_treasure");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const config = (): any => JSON.parse(readFileSync(path.join(FOLDER, "game_config.json"), "utf8"));
const slot = loadSlotFolder(FOLDER);
const { game } = slot;

/** Repeatable test randomness, not the game's. */
function rng(seed: number): Draw {
  let a = seed;
  return (_label, n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  };
}

it("the app replays rounds with exactly this engine (npm run slots -- sync)", () => {
  const read = (f: string) => readFileSync(path.join(__dirname, "../../..", f), "utf8").replace(/\r\n/g, "\n");
  expect(read("mobile/src/services/slotGameEngine.ts")).toBe(read("backend/src/slotgames/engine.ts"));
});

describe("the maths", () => {
  it("has the exact return a separate exact model gives for the same file", () => {
    expect(slot.math.rtp).toBeCloseTo(0.9607409706, 9);
  });

  it("plays to its exact return, trigger rates and shares", () => {
    const draw = rng(20261223);
    const n = 150_000;
    let sum = 0, squares = 0, free = 0, hold = 0;
    for (let i = 0; i < n; i++) {
      const r = playSlot(game, 20, draw);
      const x = r.uncapped / 20;
      sum += x;
      squares += x * x;
      if (r.free) free++;
      if (r.hold) hold++;
    }
    const mean = sum / n;
    expect(Math.abs(mean - slot.math.rtp)).toBeLessThan(4 * Math.sqrt((squares / n - mean * mean) / n));
    for (const [seen, p] of [[free, slot.math.freeChance], [hold, slot.math.holdChance]] as const) {
      expect(Math.abs(seen - n * p)).toBeLessThan(4 * Math.sqrt(n * p * (1 - p)));
    }
  });
});

describe("the rules", () => {
  it.each([
    ["TURTLE TURTLE TURTLE A A", 1, { symbol: "TURTLE", count: 3, award: 200 }],
    ["A A K A A", 1, null],
    ["K TURTLE TURTLE TURTLE TURTLE", 1, null],
    ["A WILD A A K", 3, { symbol: "A", count: 4, award: 120, multiplier: 3 }],
    ["WILD WILD WILD A A", 1, { symbol: "TURTLE", count: 3, award: 200 }], // more than five A
    ["WILD COIN A A A", 1, null],
  ])("%s", (symbols, multiplier, want) => {
    const got = lineAward(game, symbols.split(" "), multiplier);
    if (want) expect(got).toMatchObject(want);
    else expect(got).toBeNull();
  });

  it("hold and spin keeps the landed cells, resets on a prize and ends when the respins run out", () => {
    const draw = rng(5);
    let r = playSlot(game, 100, draw);
    while (!r.hold || r.hold.respins.every((x) => x.length === 0)) r = playSlot(game, 100, draw);
    const { start, respins, win } = r.hold;
    expect(start.every((p) => r.base.grid[p.row]![p.reel] === "COIN")).toBe(true);
    const cells = [start, ...respins].flat().map((p) => `${p.row}:${p.reel}`);
    expect(new Set(cells).size).toBe(cells.length);
    const lastPrize = respins.map((x) => x.length > 0).lastIndexOf(true);
    if (cells.length < 15) expect(respins.length - 1 - lastPrize).toBe(3);
    expect(win).toBe([start, ...respins].flat().reduce((a, p) => a + p.win, 0));
    expect(r.uncapped).toBe(r.base.win + (r.free?.win ?? 0) + win);
  });

  it("never pays more than the maximum win, and grows evenly with the bet", () => {
    const small = readSlotGame({ ...config(), bet_model: { ...config().bet_model, max_win: { x_bet: 1 } } });
    for (let s = 0; s < 300; s++) {
      const r = playSlot(small, 20, rng(s));
      expect(r.total).toBe(Math.min(r.uncapped, 20));
      expect(playSlot(game, 200, rng(s)).total).toBe(10 * playSlot(game, 20, rng(s)).total);
    }
  });

  it("gives the same round for the same seeds and another for others", () => {
    const a = resolveSlot(slot, 20, "server", "client", 0);
    expect(resolveSlot(slot, 20, "server", "client", 0)).toEqual(a);
    expect(resolveSlot(slot, 20, "server", "client2", 0)).not.toEqual(a);
    expect(() => resolveSlot(slot, 30, "server", "client", 0)).toThrow("not a bet");
  });
});

describe("refuses what it cannot play", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  it.each<[string, (c: any) => void, RegExp]>([
    ["an unknown rule set", (c) => (c.tumbles = {}), /config.tumbles is not supported/],
    ["ways to win", (c) => (c.evaluators[0].type = "evaluator.ways"), /evaluator.ways is not supported/],
    ["lines paid from both ends", (c) => (c.paytables.paylines.direction = "BOTH"), /direction/],
    ["a wild option it does not know", (c) => (c.evaluators[0].params.wild_win_multiplier = 2), /wild_win_multiplier is not supported/],
    ["a growing multiplier", (c) => (c.concepts[2].params.increment_amount = 1), /only a fixed wild multiplier/],
    ["a jackpot that builds up", (c) => (c.concepts[3].params.tiers[0].type = "progressive"), /only fixed jackpots/],
    ["a jackpot stated twice", (c) => (c.concepts[3].params.tiers[0].base_seed = 1), /two different values/],
    ["another kind of feature", (c) => (c.features[0].type = "feature.wheel"), /feature.wheel is not supported/],
    ["a feature nothing starts", (c) => c.concepts.shift(), /needs exactly one trigger/],
    ["fractions of a coin", (c) => (c.paytables.paylines.pays[0].count_to_award["3"] = 2.5), /whole number/],
    ["a symbol that does not exist", (c) => (c.reels.reel_strips[0].stops[0].raw_symbol_id = "GHOST"), /unknown symbol GHOST/],
    ["a board that never ends", (c) => (c.features[1].params.default_reel[0].weight = 0), /has no blank/],
    ["a newer format", (c) => (c.schema_version = 2), /schema_version 2/],
  ])("%s", (_what, change, reason) => {
    const c = config();
    change(c);
    expect(() => readSlotGame(c)).toThrow(UnsupportedSlotGame);
    expect(() => readSlotGame(c)).toThrow(reason);
  });

  it.each([null, 5, {}, { schema_version: 1 }, []])("%p", (c) => expect(() => readSlotGame(c)).toThrow(UnsupportedSlotGame));
});

describe("game folders", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(path.join(os.tmpdir(), "slots-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name: string, files: Record<string, unknown>) => {
    mkdirSync(path.join(dir, name), { recursive: true });
    for (const [f, v] of Object.entries(files)) writeFileSync(path.join(dir, name, f), typeof v === "string" ? v : JSON.stringify(v));
  };
  const manifest = { game_id: "tidepool_treasure", title: "Copy", paths: { art_set: "art_set.json" } };

  it("leaves out a broken or repeated game and still loads the rest", () => {
    write("a", { "game.json": manifest, "game_config.json": config() });
    write("b", { "game.json": manifest, "game_config.json": config() });
    write("c", { "game.json": manifest, "game_config.json": "{" });
    write("d", { "game.json": { ...manifest, game_id: "other" }, "game_config.json": config() });
    const said: string[] = [];
    expect(loadSlotLibrary([dir, path.join(dir, "none")], (l) => said.push(l)).map((s) => s.title)).toEqual(["Copy"]);
    expect(said).toHaveLength(3);
    expect(said[0]).toMatch(/b was left out: another folder already holds/);
  });

  it("only serves pictures from inside the folder", () => {
    writeFileSync(path.join(dir, "secret.png"), "x");
    write("a", { "game.json": manifest, "game_config.json": config(), "ok.png": "x", "notes.txt": "x", "art_set.json": { palette: { accent: "#ffcf3f", bad: "url(x)" }, assets: [{ id: "ok", file: "ok.png" }, { id: "sym_turtle", file: "ok.png", extras: { motif: "sea turtle" } }, { id: "sym_shell", file: "gone.png", external: { file: "ok.png" }, extras: { motif: "shield" } }, { id: "sym_a", file: "ok.png", extras: { motif: "<b>" } }, { id: "up", file: "../secret.png" }, { id: "text", file: "notes.txt" }, { id: "../x", file: "ok.png" }, { id: "gone", file: "gone.png" }] } });
    const s = loadSlotFolder(path.join(dir, "a"));
    expect([...s.art.keys()]).toEqual(["ok", "sym_turtle", "sym_shell", "sym_a"]);
    expect(s.names).toEqual({ TURTLE: "sea_turtle" });
    expect(s.palette).toEqual({ accent: "#ffcf3f" });
  });
});
