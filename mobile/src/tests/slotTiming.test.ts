import { readFileSync } from "fs";
import path from "path";
import { bigWinTitle, countMs, FEEL, planSpin, spinSound } from "@/components/studioslot/timing";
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

it("counts bigger wins for longer, and does not dress up a return of the bet or less", () => {
  const ms = [5, 20, 60, 200, 2000].map((w) => countMs(w, 20));
  expect(ms).toEqual([...ms].sort((a, b) => a - b));
  expect(countMs(20, 20)).toBe(countMs(5, 20));
  expect(spinSound({ win: 20 }, 20)).toBe("slot_returned");
  expect(spinSound({ win: 21 }, 20)).toBe("slot_win_small");
  expect([25, 30, 60].map(bigWinTitle)).toEqual(["BIG WIN", "HUGE WIN", "COLOSSAL WIN"]);
});
