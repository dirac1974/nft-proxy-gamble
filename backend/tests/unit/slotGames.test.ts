import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { lineAward, playSlot, readSlotGame, slotMath, UnsupportedSlotGame, type Draw } from "../../src/slotgames/engine.js";
import { GAME_FOLDERS, loadSlotFolder, loadSlotLibrary, resolveSlot } from "../../src/slotgames/library.js";

const FOLDER = path.join(GAME_FOLDERS[0]!, "tidepool_treasure");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const config = (): any => JSON.parse(readFileSync(path.join(FOLDER, "game_config.json"), "utf8"));
/** The same game with hold and spin in place of the rising tide: studio games may still use it. */
const holdConfig = () => {
  const c = config();
  const reel = { BLANK: 14000, V1: 520, V2: 280, V3: 100, V5: 40, V10: 20, MINI: 20, MINOR: 4, MAJOR: 1 };
  const seeds = { MINI: 15, MINOR: 50, MAJOR: 500 };
  c.features[1] = {
    key: "hold_and_spin", type: "feature.hold_and_spin", order: 100,
    params: {
      type: "individual_reels", grid: { rows: 3, cols: 5 }, initial_respins: 3, trigger_count: 6, blank_symbol: "BLANK", seed_cells: "landed",
      default_reel: Object.entries(reel).map(([symbol, weight]) => ({ symbol, weight })),
      prize_values: { ...Object.fromEntries([1, 2, 3, 5, 10].map((value) => [`V${value}`, { type: "credit_multiplier", value }])), ...Object.fromEntries(Object.entries(seeds).map(([k, seed]) => [k, { type: "jackpot", seed }])) },
    },
  };
  c.concepts[1].params.feature_key = "hold_and_spin";
  c.concepts.push({ key: "jackpots", type: "concept.jackpots", order: 100, scope: "base", params: { tiers: Object.entries(seeds).map(([name, x]) => ({ name, type: "static", base_seed: x * 20, base_denomination: 20, scale_by_bet: true })) } });
  return c;
};
const slot = loadSlotFolder(FOLDER);
const holdGame = readSlotGame(holdConfig());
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
  it("has the exact return a separate exact model gives for the same reels with hold and spin", () => {
    expect(slotMath(holdGame).rtp).toBeCloseTo(0.9607409706, 9);
  });

  it("works out the rising tide the same way as adding up every number of coins and pearls", () => {
    // Slowly: k start coins, then of 75 cells a coins and b pearls (multinomial), each coin worth the mean.
    const t = game.tide!;
    const total = t.prizes.reduce((a, p) => a + p.weight, 0);
    const of = (kind: string) => t.prizes.filter((p) => p.kind === kind);
    const share = (kind: string) => of(kind).reduce((a, p) => a + p.weight, 0) / total;
    const mean = of("coin").reduce((a, p) => a + (p.weight * p.value) / 20, 0) / (share("coin") * total);
    const n = 75, pc = share("coin"), pp = share("pearl");
    const log = [0];
    for (let i = 1; i <= n; i++) log.push(log[i - 1]! + Math.log(i));
    let want = 0;
    const windows = game.reels.map((s) => s.symbols.map((_x, i) => [0, 1, 2].filter((r) => s.symbols[(i + r) % s.symbols.length] === "COIN").length));
    const coins = windows.reduce<Record<number, number>>((d, reel) => {
      const next: Record<number, number> = {};
      for (const [a, p] of Object.entries(d)) for (const b of reel) next[Number(a) + b] = (next[Number(a) + b] ?? 0) + p / reel.length;
      return next;
    }, { 0: 1 });
    for (const [k, p] of Object.entries(coins)) {
      if (Number(k) < 6) continue;
      for (let a = 0; a <= n; a++)
        for (let b = 0; a + b <= n; b++) {
          const q = Math.exp(log[n]! - log[a]! - log[b]! - log[n - a - b]! + a * Math.log(pc) + b * Math.log(pp) + (n - a - b) * Math.log(1 - pc - pp));
          want += p * q * (Number(k) + a) * mean * (1 + b);
        }
      want += (p * n * of("fixed").reduce((x, f) => x + f.weight * f.value, 0)) / total;
    }
    expect(slot.math.parts.tide).toBeCloseTo(want, 9);
    expect(slot.math.rtp).toBeCloseTo(0.95903, 5);
  });

  it.each([["rising tide", game], ["hold and spin", holdGame]])("plays to its exact return, trigger rates and shares with %s", (_name, game) => {
    const math = slotMath(game);
    const draw = rng(20261223);
    const n = 150_000;
    let sum = 0, squares = 0, free = 0, hold = 0, tide = 0;
    for (let i = 0; i < n; i++) {
      const r = playSlot(game, 20, draw);
      const x = r.uncapped / 20;
      sum += x;
      squares += x * x;
      if (r.free) free++;
      if (r.hold) hold++;
      if (r.tide) tide++;
    }
    const mean = sum / n;
    expect(Math.abs(mean - math.rtp)).toBeLessThan(4 * Math.sqrt((squares / n - mean * mean) / n));
    for (const [seen, p] of [[free, math.freeChance], [hold, math.holdChance], [tide, math.tideChance]] as const) {
      expect(Math.abs(seen - n * p)).toBeLessThanOrEqual(4 * Math.sqrt(n * p * (1 - p)));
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
    let r = playSlot(holdGame, 100, draw);
    while (!r.hold || r.hold.respins.every((x) => x.length === 0)) r = playSlot(holdGame, 100, draw);
    const { start, respins, win } = r.hold;
    expect(start.every((p) => r.base.grid[p.row]![p.reel] === "COIN")).toBe(true);
    const cells = [start, ...respins].flat().map((p) => `${p.row}:${p.reel}`);
    expect(new Set(cells).size).toBe(cells.length);
    const lastPrize = respins.map((x) => x.length > 0).lastIndexOf(true);
    if (cells.length < 15) expect(respins.length - 1 - lastPrize).toBe(3);
    expect(win).toBe([start, ...respins].flat().reduce((a, p) => a + p.win, 0));
    expect(r.uncapped).toBe(r.base.win + (r.free?.win ?? 0) + win);
  });

  it("a rising tide always has five waves, and pearls multiply the coins but not the fixed prizes", () => {
    const draw = rng(5);
    const seen = new Set<string>();
    for (let n = 0; n < 200_000 && seen.size < 3; n++) {
      const r = playSlot(game, 100, draw);
      if (!r.tide) continue;
      const { start, waves, chest, multiplier, fixed, win } = r.tide;
      expect(start.length).toBeGreaterThanOrEqual(6);
      expect(start.every((p) => p.kind === "coin" && r.base.grid[p.row]![p.reel] === "COIN")).toBe(true);
      expect(waves).toHaveLength(5); // however good a wave was
      for (const w of waves) expect(new Set(w.map((p) => `${p.row}:${p.reel}`)).size).toBe(w.length);
      const all = [...start, ...waves.flat()];
      const sum = (kind: string) => all.filter((p) => p.kind === kind).reduce((a, p) => a + p.win, 0);
      expect(chest).toBe(sum("coin"));
      expect(multiplier).toBe(1 + all.filter((p) => p.kind === "pearl").length);
      expect(fixed).toBe(sum("fixed"));
      expect(win).toBe(chest * multiplier + fixed);
      expect(r.uncapped).toBe(r.base.win + (r.free?.win ?? 0) + win);
      all.forEach((p) => seen.add(p.kind));
    }
    expect(seen).toEqual(new Set(["coin", "pearl", "fixed"]));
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
    ["a jackpot that builds up", (c) => (c.concepts.push(holdConfig().concepts[3]), (c.concepts[3].params.tiers[0].type = "progressive")), /only fixed jackpots/],
    ["a jackpot stated twice", (c) => (Object.assign(c, holdConfig()), (c.concepts[3].params.tiers[0].base_seed = 1)), /two different values/],
    ["a tide that can grow", (c) => (c.features[1].params.extra_wave_symbol = "PEARL"), /extra_wave_symbol is not supported/],
    ["a tide prize it does not know", (c) => (c.features[1].params.values.PEARL.type = "wheel"), /prize type "wheel"/],
    ["another kind of feature", (c) => (c.features[0].type = "feature.wheel"), /feature.wheel is not supported/],
    ["a feature nothing starts", (c) => c.concepts.shift(), /needs exactly one trigger/],
    ["fractions of a coin", (c) => (c.paytables.paylines.pays[0].count_to_award["3"] = 2.5), /whole number/],
    ["a symbol that does not exist", (c) => (c.reels.reel_strips[0].stops[0].raw_symbol_id = "GHOST"), /unknown symbol GHOST/],
    ["a board that never ends", (c) => (Object.assign(c, holdConfig()), (c.features[1].params.default_reel[0].weight = 0)), /has no blank/],
    ["a tide with no empty cells", (c) => (c.features[1].params.cell[0].weight = 0), /has no blank/],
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
    write("a", { "game.json": manifest, "game_config.json": config(), "ok.png": "x", "notes.txt": "x", "art_set.json": { ambient: "lasers", palette: { accent: "#ffcf3f", bad: "url(x)" }, assets: [{ id: "anim_sym_a", file: "ok.png", frames: 8, ms: 900 }, { id: "anim_sym_k", file: "ok.png" }, { id: "anim_sym_q", file: "ok.png", frames: 1e9, ms: 5 }, { id: "ok", file: "ok.png" }, { id: "sym_turtle", file: "ok.png", extras: { motif: "sea turtle" } }, { id: "sym_shell", file: "gone.png", external: { file: "ok.png" }, extras: { motif: "shield" } }, { id: "sym_a", file: "ok.png", extras: { motif: "<b>" } }, { id: "up", file: "../secret.png" }, { id: "text", file: "notes.txt" }, { id: "../x", file: "ok.png" }, { id: "gone", file: "gone.png" }] } });
    const s = loadSlotFolder(path.join(dir, "a"));
    expect([...s.art.keys()]).toEqual(["anim_sym_a", "ok", "sym_turtle", "sym_shell", "sym_a"]);
    expect(s.anim).toEqual({ anim_sym_a: { frames: 8, ms: 900 } });
    expect(s.ambient).toBeNull();
    write("a", { "art_set.json": { ambient: "fireflies" } });
    expect(loadSlotFolder(path.join(dir, "a")).ambient).toBe("fireflies");
    expect(s.names).toEqual({ TURTLE: "sea_turtle" });
    expect(s.palette).toEqual({ accent: "#ffcf3f" });
  });
});
