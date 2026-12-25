import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { GAMES } from "../../src/videopoker/catalogue.js";
import { RETURNS } from "../../src/videopoker/returns.js";
import { COIN_VALUES, JOKER, MAX_STAKE, MODES, REEL_LINES, TIMES, carryFor, classify, dealTimes, drawRound, evaluate, gameOf, payPerCoin, playId, readPlayId, rulesFor, winningCards, type Play } from "../../src/videopoker/engine.js";
import { timesReturn } from "../../src/videopoker/analyse.js";
import { tableNearest } from "../../src/services/pokerSettings.js";
import { generateDeck, hashServerSeed, picker } from "../../src/services/videoPoker.js";

const ROOT = path.resolve(__dirname, "../../..");
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");
/** "Ks" and so on; "JK" is a joker. */
const cards = (s: string) => s.split(" ").map((c, i) => (c === "JK" ? JOKER + (i % 2) : "23456789TJQKA".indexOf(c[0]!) + 13 * "cdhs".indexOf(c[1]!)));
const row = (game: string, hand: string) => { const g = gameOf(game)!; return g.rows[evaluate(g, cards(hand))]?.code ?? "LOSE"; };
const play = (p: Partial<Play>): Play => ({ game: "jacks-or-better", table: "9-6", mode: "hands", lines: 1, coins: 5, coinValue: 1, ...p });

it("the app has the same rules (npm run poker -- sync)", () => {
  for (const f of ["engine", "catalogue", "returns"]) {
    expect(read(`mobile/src/services/videoPoker/${f}.ts`)).toBe(read(`backend/src/videopoker/${f}.ts`).replaceAll(/(from "\.\/\w+)\.js"/g, '$1"'));
  }
});

it.each([
  ["jacks-or-better", "Ts Js Qs Ks As", "ROYAL_FLUSH"], ["jacks-or-better", "As 2s 3s 4s 5s", "STRAIGHT_FLUSH"], ["jacks-or-better", "Tc Td 4h 7s 9c", "LOSE"], ["tens-or-better", "Tc Td 4h 7s 9c", "TENS_OR_BETTER"],
  ["jacks-or-better", "Qs Kd Ac 2h 3s", "LOSE"], ["bonus-poker", "2c 2d 2h 2s Kd", "FOUR_2_3_4"], ["bonus-poker", "5c 5d 5h 5s Kd", "FOUR_5_K"],
  ["double-double-bonus", "Ac Ad Ah As 4d", "FOUR_ACES_KICKER"], ["double-double-bonus", "Ac Ad Ah As 5d", "FOUR_ACES"], ["double-double-bonus", "3c 3d 3h 3s Ad", "FOUR_2_3_4_KICKER"], ["double-double-bonus", "3c 3d 3h 3s 5d", "FOUR_2_3_4"],
  ["super-double-bonus", "Jc Jd Jh Js 5d", "FOUR_J_Q_K"], ["aces-and-eights", "8c 8d 8h 8s 5d", "FOUR_ACES_EIGHTS"], ["aces-and-eights", "7c 7d 7h 7s 5d", "FOUR_SEVENS"], ["triple-bonus", "Qc Qd 4h 7s 9c", "LOSE"], ["triple-bonus", "Kc Kd 4h 7s 9c", "KINGS_OR_BETTER"],
  ["deuces-wild", "2c 2d 2h 2s Kd", "FOUR_DEUCES"], ["deuces-wild", "2c 2d 2h Ts Ks", "WILD_ROYAL"], ["deuces-wild", "2c 2d 2h Ts Td", "FIVE_OF_A_KIND"], ["deuces-wild", "2c 3d 4h 5s Ad", "STRAIGHT"], ["deuces-wild", "2c 3d 3h 5s 5d", "FULL_HOUSE"],
  ["bonus-deuces", "2c 2d 2h 2s Ad", "FOUR_DEUCES_ACE"], ["bonus-deuces", "2c 2d 2h As Ad", "FIVE_ACES"], ["bonus-deuces", "2c 2d 2h 4s 4d", "FIVE_3_4_5"],
  ["joker-poker", "JK Kd 4h 7s 9c", "KINGS_OR_BETTER"], ["joker-poker", "JK Qd 4h 7s 9c", "LOSE"], ["joker-poker", "JK 2d 2h 2s 2c", "FIVE_OF_A_KIND"], ["joker-poker", "Td Jd Qd Kd Ad", "NATURAL_ROYAL"],
  ["double-joker", "JK JK Td Qd Ad", "WILD_ROYAL"], ["deuces-and-joker", "JK 2d 2h 2s 2c", "FIVE_WILDS"], ["deuces-and-joker", "Kd 2d 2h 2s 2c", "FOUR_DEUCES"],
])("%s: %s is %s", (game, hand, code) => expect(row(game, hand)).toBe(code));

it("lights up only the cards that make the win", () => {
  const lit = (g: string, h: string) => winningCards(gameOf(g)!, cards(h)).join("");
  expect(lit("jacks-or-better", "Kc 3d Kh 7s 9c")).toBe("02");
  expect(lit("jacks-or-better", "Kc 3d Kh 3s 9c")).toBe("0123");
  expect(lit("deuces-wild", "2c 3d 9h 9s 7c")).toBe("023");
  expect(lit("deuces-wild", "2c 2d Kh 9s 7c")).toBe("012");
  expect(lit("joker-poker", "JK Kd 4h 7s 9c")).toBe("01");
  expect(lit("jacks-or-better", "4c 3d Kh 7s 9c")).toBe("");
});

it("pays the big royal only for five coins", () => {
  const g = gameOf("jacks-or-better")!, t = g.tables[0]!;
  expect([1, 4, 5].map((c) => payPerCoin(g, t, 0, c))).toEqual([250, 250, 800]);
});

describe("the catalogue", () => {
  it("has a full table for every game, best first, with a starting table and unique names", () => {
    expect(new Set(GAMES.map((g) => g.id)).size).toBe(GAMES.length);
    for (const g of GAMES) {
      expect(new Set(g.tables.map((t) => t.id)).size).toBe(g.tables.length);
      expect(g.tables.map((t) => t.id)).toContain(g.start);
      for (const t of g.tables) expect(t.pays).toHaveLength(g.rows.length);
      if (g.carry) expect(g.carry).toHaveLength(g.rows.length);
      const r = g.tables.map((t) => RETURNS[g.id]![t.id]!.rtp);
      expect(r).toEqual([...r].sort((a, b) => b - a));
    }
  });

  it("stores no more for a hand that another row would pay better", () => {
    // Rows are tried in order. With wild cards one hand can fit several, so no later row that it also fits may pay more.
    for (const g of GAMES.filter((x) => x.deuces || x.deck > 52)) for (const t of g.tables) {
      const pay = (cat: string) => Math.max(...g.rows.flatMap((r, i) => (r.cat === cat ? [t.pays[i]!] : [])), 0);
      const order = ["STRAIGHT_FLUSH", "FOUR", "FULL_HOUSE", "FLUSH", "STRAIGHT", "THREE"].map(pay);
      expect([g.id, t.id, order]).toEqual([g.id, t.id, [...order].sort((a, b) => b - a)]);
      expect(pay("WILD_ROYAL")).toBeGreaterThanOrEqual(pay("STRAIGHT_FLUSH"));
    }
  });

  it("picks the best table under a target return", () => {
    const g = gameOf("jacks-or-better")!;
    expect([1.02, 0.98, 0.9729, 0.9].map((x) => tableNearest(g, x))).toEqual(["9-6", "8-5", "7-5", "6-5"]);
  });
});

describe("bets", () => {
  it("reads back every bet it writes", () => {
    for (const g of GAMES) for (const t of g.tables) for (const m of MODES) {
      const p = play({ game: g.id, table: t.id, mode: m.id, lines: m.lines[0]! });
      expect(readPlayId(playId(p))).toEqual(p);
    }
    expect(readPlayId("vp:x:y:hands1:c5")).toBeNull();
    expect(readPlayId("slots-lion")).toBeNull();
  });

  it("costs five coins a hand, six with Lucky Times and ten with Carry X", () => {
    expect(rulesFor(play({ lines: 10 }))!.stake).toBe(50);
    expect(rulesFor(play({ mode: "times", lines: 10 }))!.stake).toBe(60);
    expect(rulesFor(play({ mode: "carry", lines: 10, coinValue: 5 }))!.stake).toBe(500);
    expect(rulesFor(play({ mode: "reel", lines: 9, coins: 2 }))!.stake).toBe(18);
  });

  it("refuses what is not on offer", () => {
    for (const bad of [{ lines: 2 }, { coins: 0 }, { coins: 6 }, { coins: 1.5 }, { coinValue: 3 }, { table: "10-6" }, { game: "x" }, { mode: "times" as const, coins: 4 }, { mode: "carry" as const, lines: 1 }, { mode: "carry" as const, lines: 3, game: "all-american", table: "30-8" }, { lines: 100, coinValue: 5 }]) {
      expect(rulesFor(play(bad))).toBeNull();
    }
    for (const v of COIN_VALUES) expect(rulesFor(play({ lines: 100, coinValue: v }))?.stake ?? 0).toBeLessThanOrEqual(MAX_STAKE);
  });
});

const rounds = (p: Partial<Play>, seed: string, holds: boolean[], times?: number[]) => {
  const rules = rulesFor(play(p))!;
  const pick = picker(seed, "client", 0);
  return { rules, deck: generateDeck(seed, "client", 0, rules.game.deck), pick, round: drawRound(rules, generateDeck(seed, "client", 0, rules.game.deck), holds, times ?? new Array(rules.lines).fill(1), pick) };
};

describe("the draw", () => {
  const holds = [true, false, true, false, false];

  it("never deals a card twice in a hand, nor one that was thrown away", () => {
    for (let i = 0; i < 60; i++) for (const [game, table] of [["jacks-or-better", "9-6"], ["double-joker", "9-5-4"]] as const) {
      const { round, deck } = rounds({ game, table, lines: 100 }, `s${i}`, holds);
      expect(round.lines).toHaveLength(100);
      for (const { cards: c } of round.lines) {
        expect(new Set(c).size).toBe(5);
        expect([c[0], c[2]]).toEqual([deck[0], deck[2]]);
        for (const gone of [1, 3, 4]) expect(c).not.toContain(deck[gone]);
      }
    }
  });

  it("deals every other hand evenly from the 47 cards that are left", () => {
    const seen = new Map<number, number>();
    const n = 300;
    let total = 0;
    const { deck } = rounds({}, "even", holds);
    for (let i = 0; i < n; i++) for (const l of drawRound(rulesFor(play({ lines: 100 }))!, deck, holds, new Array(100).fill(1), picker(`even${i}`, "c", 0)).lines.slice(1)) for (const k of [1, 3, 4]) { seen.set(l.cards[k]!, (seen.get(l.cards[k]!) ?? 0) + 1); total++; }
    expect(seen.size).toBe(47);
    const want = total / 47;
    expect([...seen.values()].reduce((a, c) => a + (c - want) ** 2 / want, 0)).toBeLessThan(81.4); // 99.9% point, 46 degrees of freedom
  });

  it("Reel Poker fills the window from one deck and keeps held cards in their whole reel", () => {
    const { round, deck } = rounds({ mode: "reel", lines: 20 }, "reel", holds);
    const w = round.window!;
    for (const reel of [0, 2]) expect(w.map((r) => r[reel])).toEqual([deck[reel], deck[reel], deck[reel]]);
    const drawn = w.flatMap((r) => [r[1]!, r[3]!, r[4]!]);
    expect(new Set(drawn).size).toBe(9);
    for (const c of drawn) expect(deck.slice(0, 5)).not.toContain(c);
    round.lines.forEach((l, i) => expect(l.cards).toEqual(REEL_LINES[i]!.map((r, reel) => w[r]![reel])));
    expect(new Set(REEL_LINES.map((l) => l.join())).size).toBe(20);
  });

  it("multiplies wins line by line and leaves a multiplier behind in Carry X", () => {
    const g = gameOf("jacks-or-better")!;
    for (let i = 0; i < 200; i++) {
      const times = [1, 2, 12];
      const { round } = rounds({ mode: "carry", lines: 3, coinValue: 5 }, `c${i}`, holds, times);
      round.lines.forEach((l, n) => {
        expect(l.win).toBe(payPerCoin(g, g.tables[0]!, l.row, 5) * 25 * times[n]!);
        expect(l.next).toBe(carryFor(g, l.row, 3));
      });
      expect(round.total).toBe(round.lines.reduce((a, l) => a + l.win, 0));
    }
    const at = (code: string, lines: number) => carryFor(g, g.rows.findIndex((r) => r.code === code), lines);
    expect([at("FULL_HOUSE", 3), at("ROYAL_FLUSH", 3), at("ROYAL_FLUSH", 10), at("FOUR_OF_A_KIND", 5), carryFor(g, -1, 10)]).toEqual([12, 2, 7, 3, 1]);
  });

  it("Lucky Times comes 1 deal in 15 and averages 4.05, a return of 0.28% more", () => {
    const n = 60_000;
    const got = Array.from({ length: n }, (_, i) => dealTimes(picker(`t${i}`, "c", 0))).filter((t) => t > 1);
    expect(Math.abs(got.length / n - 1 / 15)).toBeLessThan(0.0036); // 3.5 standard errors
    expect(Math.abs(got.reduce((a, t) => a + t, 0) / got.length - 4.05)).toBeLessThan(0.12);
    expect(TIMES.reduce((a, t) => a + t.weight, 0)).toBe(100);
    expect(timesReturn(1)).toBeCloseTo(1.0027778, 6);
  });
});

// The app replays every hand from the revealed seed. After a deliberate change: UPDATE_VECTORS=1 npx jest tests/unit/pokerEngine
it("the app's test vectors are what this engine produces", () => {
  const FILE = path.join(ROOT, "mobile/src/tests/pokerVectors.json");
  // Every game in every way it can be played, with the pay tables, hand counts and coins taking turns...
  const bets: Partial<Play>[] = GAMES.flatMap((g, n) => MODES.filter((m) => m.id !== "carry" || g.carry).map((m, k) => ({
    game: g.id, table: g.tables[(n + k) % g.tables.length]!.id, mode: m.id, lines: m.lines.filter((x) => x <= 10 || m.id === "reel")[n % Math.min(3, m.lines.length)]!, coins: m.extra ? 5 : 1 + ((n + k) % 5), coinValue: 5,
  })));
  // ...and every hand count of one game with a hand that wins.
  const winners: Partial<Play>[] = MODES.flatMap((m) => m.lines.map((lines) => ({ mode: m.id, lines })));
  const vectors = [...bets.map((b) => [b, false] as const), ...winners.map((b) => [b, true] as const)].map(([b, mustWin], n) => {
    for (let i = 0; ; i++) {
      const serverSeed = `poker-${n}-${i}`, clientSeed = `client${n}`, p = play(b), rules = rulesFor(p)!, pick = picker(serverSeed, clientSeed, 0);
      const deck = generateDeck(serverSeed, clientSeed, 0, rules.game.deck);
      const holds = [0, 1, 2, 3, 4].map((k) => ((n * 7 + i * 3) >> k) % 2 === 1);
      const times = p.mode === "times" ? new Array<number>(p.lines).fill(dealTimes(pick)) : Array.from({ length: p.lines }, (_, k) => (p.mode === "carry" ? [1, 4, 12, 2][(k + n) % 4]! : 1));
      const round = drawRound(rules, deck, holds, times, pick);
      if (mustWin && (round.total === 0 || holds.every(Boolean) || (p.mode === "times" && times[0] === 1))) continue;
      return { serverSeed, serverSeedHash: hashServerSeed(serverSeed), clientSeed, gameType: playId(p), dealt: deck.slice(0, 5), holds, times, lines: round.lines.map((l) => ({ cards: l.cards, rank: rules.game.rows[l.row]?.code ?? "LOSE", times: l.times, win: l.win, next: l.next })), window: round.window, payout: round.total };
    }
  });
  if (process.env.UPDATE_VECTORS) writeFileSync(FILE, `[\n${vectors.map((v) => `  ${JSON.stringify(v)}`).join(",\n")}\n]\n`);
  expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(vectors);
});
