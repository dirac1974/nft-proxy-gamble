import { readFileSync } from "fs";
import path from "path";
import { bigWinTitle, chimeRate, countMs, FEEL, planSpin, reelRun, showMs, spinSound } from "@/components/studioslot/timing";
import { readSlotGame } from "@/services/slotGameEngine";

const game = readSlotGame(JSON.parse(readFileSync(path.join(__dirname, "../../../games/tidepool_treasure/game_config.json"), "utf8")));
/** Rows top to bottom; L lighthouse, C coin, . nothing special. */
const grid = (...rows: string[]) => rows.map((r) => [...r].map((c) => ({ L: "LIGHTHOUSE", C: "COIN" })[c] ?? "A"));
const tense = (...rows: string[]) => planSpin(game, grid(...rows)).tense.map(Number).join("");

describe("when the reels stop", () => {
  it("is left to right at an even pace on an ordinary spin", () => {
    const plan = planSpin(game, grid(".....", ".....", "....."));
    expect(plan.stops).toEqual([900, 1150, 1400, 1650, 1900]);
    expect(plan.end).toBe(1900 + FEEL.settle);
  });

  it.each([
    ["two lighthouses with reels to come", ["L....", "..L..", "....."], "00011"],
    ["the third one ends it", ["L....", "..L..", "...L."], "00010"],
    ["two on the last two reels leave nothing to wait for", ["...L.", "....L", "....."], "00000"],
    ["three coins at once, three more can come", ["C....", "C....", "C...."], "01111"],
    ["three coins before the last reel, which can show three", ["..CC.", "...C.", "....."], "00001"],
    ["two coins before the last reel are too few", ["..C..", "...C.", "....."], "00000"],
    ["enough coins already", ["CC...", "CC...", "CC..."], "01000"],
    ["nothing on the first reel", [".....", ".....", "....."], "00000"],
  ])("builds tension only while a feature can still land: %s", (_what, rows, want) => {
    expect(tense(...rows)).toBe(want);
  });

  it("never teases with a reel that cannot complete the feature", () => {
    const g = grid("L....", ".L...", ".....");
    const [a, b, c, d, e] = game.reels;
    const without = (r: typeof a) => ({ ...r!, symbols: r!.symbols.map((s) => (s === "LIGHTHOUSE" ? "A" : s)) });
    expect(planSpin(game, g).tense).toEqual([false, false, true, true, true]);
    expect(planSpin({ ...game, reels: [a!, b!, without(c), without(d), without(e)] }, g).tense).not.toContain(true);
  });

  it("waits longer on a tense reel, never in free games, and does not move at all with reduced motion", () => {
    const g = grid("L....", "..L..", ".....");
    expect(planSpin(game, g).stops[3]).toBe(1400 + FEEL.stagger + FEEL.tense);
    expect(planSpin(game, g, { free: true }).tense).not.toContain(true);
    expect(planSpin(game, g, { still: true }).stops).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("suspense", () => {
  it("grows from reel to reel", () => {
    const { stops, tense } = planSpin(game, grid("L....", ".L...", "....."));
    const waits = stops.map((s, i) => s - (stops[i - 1] ?? 0)).filter((_, i) => tense[i]);
    expect(waits).toEqual([0, 1, 2].map((n) => FEEL.stagger + FEEL.tense + n * FEEL.tenser));
  });

  it("follows the symbols it waits for, and rings only while they can still lead somewhere", () => {
    expect(planSpin(game, grid("L....", "..L..", "...L."))).toMatchObject({ hits: [1, 0, 2, 3, 0], chasing: ["LIGHTHOUSE"] });
    expect(planSpin(game, grid(".....", ".....", "....L"))).toMatchObject({ hits: [0, 0, 0, 0, 0], chasing: [] });
    expect(chimeRate(1)).toBe(1);
    expect(chimeRate(3)).toBeGreaterThan(chimeRate(2));
  });
});

describe("how a reel runs", () => {
  const speeds = (stopAt: number, from: number | null) => {
    const { legs } = reelRun(3, stopAt, from);
    return { legs: legs.map((l, i) => ({ ...l, mean: (l.to - (legs[i - 1]?.to ?? -FEEL.lift)) / l.ms })) };
  };

  it("ends exactly on its symbols, a little too far, whatever the time", () => {
    for (const [stopAt, from] of [[900, null], [558, null], [1900, null], [2750, 1400], [5350, 3750]] as const) {
      const r = reelRun(3, stopAt, from);
      expect(r.legs.at(-1)!.to).toBeCloseTo(r.total + FEEL.overshoot, 6);
      expect(r.legs.reduce((n, l) => n + l.ms, 0)).toBeCloseTo(stopAt, 6);
      expect(r.laps * r.lap + r.lap + 11).toBe(r.total); // whole laps, so nothing jumps
      expect(r.legs.every((l) => l.ms > 0)).toBe(true);
    }
  });

  it("is equally fast on every reel, and a tense one surges, then crawls in", () => {
    const usual = [900, 1150, 1400, 1650, 1900].map((s) => speeds(s, null).legs[1]!.mean * 1000);
    for (const v of usual) expect(Math.abs(v / FEEL.speed - 1)).toBeLessThan(0.2);
    const [, cruise, , surge, slow] = speeds(2750, 1400).legs;
    expect(surge!.mean).toBeGreaterThan(cruise!.mean * 1.2);
    expect(slow!.v1).toBeLessThan(cruise!.v0 * 0.3);
  });
});

it("shows a win for as long as its slowest symbol moves", () => {
  expect(showMs({ anim_sym_wild: { ms: 1500 }, anim_sym_star: { ms: 1300 } }, ["STAR", "WILD", "A"])).toBe(1500);
  expect(showMs({}, ["A"])).toBe(1200);
});

it("counts bigger wins for longer, and does not dress up a return of the bet or less", () => {
  const ms = [5, 20, 60, 200, 2000].map((w) => countMs(w, 20));
  expect(ms).toEqual([...ms].sort((a, b) => a - b));
  expect(countMs(20, 20)).toBe(countMs(5, 20));
  expect(spinSound({ win: 20 }, 20)).toBe("slot_returned");
  expect(spinSound({ win: 21 }, 20)).toBe("slot_win_small");
  expect([25, 30, 60].map(bigWinTitle)).toEqual(["BIG WIN", "HUGE WIN", "COLOSSAL WIN"]);
});
