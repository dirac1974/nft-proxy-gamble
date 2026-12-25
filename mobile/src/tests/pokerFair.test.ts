import vectors from "./pokerVectors.json";
import { betRemembered, rememberBet, verifyPoker, type PokerHand, type PokerResult } from "@/services/pokerFair";
import { coinValuesFor, fitBet, returnOf, stakeOf, tableName } from "@/services/videoPoker/bets";
import { GAMES } from "@/services/videoPoker/catalogue";
import { MODES, readPlayId, rulesFor, winningCards, gameOf } from "@/services/videoPoker/engine";

// The vectors come from the server's own code: every game, every way to play.
const cases = (vectors as unknown as (PokerResult & { serverSeedHash: string; clientSeed: string; gameType: string; dealt: number[]; times: number[] })[]).map((v) => {
  const bet = readPlayId(v.gameType)!;
  const hand: PokerHand & { gameType: string } = { sessionId: "s", bet, gameType: v.gameType, stake: stakeOf(bet), serverSeedHash: v.serverSeedHash, clientSeed: v.clientSeed, dealtCards: v.dealt, times: v.times };
  return { hand, result: { serverSeed: v.serverSeed, holds: v.holds, lines: v.lines, window: v.window, payout: v.payout } as PokerResult };
});
const OK = { seedHashMatches: true, outcomeMatches: true, payoutMatches: true };

describe("checking a video poker hand on this device", () => {
  it("agrees with the server on every game and way to play", () => {
    expect(new Set(cases.map((c) => c.hand.bet.game)).size).toBe(GAMES.length);
    expect(new Set(cases.map((c) => c.hand.bet.mode)).size).toBe(MODES.length);
    for (const { hand, result } of cases) expect([hand.gameType, verifyPoker(hand, result)]).toEqual([hand.gameType, OK]);
  });

  it("compares a hand picked up again with what this device sent", () => {
    const { hand, result } = cases[0]!;
    const { gameType: _gameType, ...again } = hand; // the server's description, without the start
    expect(betRemembered(again)).toBe(false);
    const other = gameOf(hand.bet.game)!.tables.find((t) => t.id !== hand.bet.table)!;
    rememberBet(hand.serverSeedHash, hand.bet, "another seed than the server says");
    expect(verifyPoker(again, result).outcomeMatches).toBe(false);
    rememberBet(hand.serverSeedHash, { ...hand.bet, table: other.id }, hand.clientSeed);
    expect(verifyPoker(again, result).outcomeMatches).toBe(false);
    rememberBet(hand.serverSeedHash, hand.bet, hand.clientSeed);
    expect(betRemembered(again)).toBe(true);
    expect(verifyPoker(again, result)).toEqual(OK);
  });

  it("notices anything that was changed", () => {
    for (const mode of MODES) {
      const { hand, result } = cases.find((c) => c.hand.bet.mode === mode.id && c.hand.bet.lines > 1 && c.result.payout > 0 && c.result.holds.includes(false))!;
      const at = result.lines.length - 1;
      const lines = (change: Partial<(typeof result.lines)[number]>) => result.lines.map((l, i) => (i === at ? { ...l, ...change } : l));
      const cards = result.lines[at]!.cards;
      expect(verifyPoker(hand, { ...result, serverSeed: `${result.serverSeed}x` }).seedHashMatches).toBe(false);
      expect(verifyPoker(hand, { ...result, lines: lines({ cards: [...cards.slice(1), cards[0]!] }) }).outcomeMatches).toBe(false);
      expect(verifyPoker(hand, { ...result, lines: lines({ rank: "ROYAL_FLUSH" }) }).outcomeMatches).toBe(false);
      expect(verifyPoker(hand, { ...result, lines: result.lines.slice(1) }).outcomeMatches).toBe(false);
      expect(verifyPoker({ ...hand, dealtCards: [...hand.dealtCards].reverse() }, result).outcomeMatches).toBe(false);
      expect(verifyPoker(hand, { ...result, payout: result.payout - 1 }).payoutMatches).toBe(false);
      expect(verifyPoker(hand, { ...result, lines: lines({ win: result.lines[at]!.win + 1 }) }).payoutMatches).toBe(false);
      expect(verifyPoker({ ...hand, stake: hand.stake + 1 }, result).payoutMatches).toBe(false);
      // Dealt under another pay table than the one that was asked for.
      const other = gameOf(hand.bet.game)!.tables.find((t) => t.id !== hand.bet.table);
      if (other) expect(verifyPoker({ ...hand, bet: { ...hand.bet, table: other.id } }, result).outcomeMatches).toBe(false);
    }
  });

  it("notices a Lucky Times multiplier that was hidden", () => {
    const { hand, result } = cases.find((c) => c.hand.bet.mode === "times" && c.hand.times[0]! > 1)!;
    expect(verifyPoker({ ...hand, times: hand.times.map(() => 1) }, result).outcomeMatches).toBe(false);
  });
});

describe("bets", () => {
  it("every bet the menu can make is one the server takes", () => {
    let n = 0;
    for (const g of GAMES) for (const m of MODES) for (const lines of m.lines) for (const coins of [1, 5]) {
      if (m.extra && coins < 5) continue;
      for (const coinValue of coinValuesFor({ mode: m.id, lines, coins })) {
        const bet = fitBet({ game: g.id, mode: m.id, lines, coins, coinValue });
        expect(bet).toMatchObject({ mode: m.id, lines, coins, coinValue });
        const rules = rulesFor({ ...bet, table: gameOf(bet.game)!.start });
        expect([bet, rules?.stake]).toEqual([bet, stakeOf(bet)]);
        n++;
      }
    }
    expect(n).toBeGreaterThan(1000);
  });

  it("shows the return of the bet in play", () => {
    const at = (mode: "hands" | "reel" | "times" | "carry", lines: number, coins = 5) => returnOf("jacks-or-better", "9-6", { mode, lines, coins });
    expect(at("hands", 1)).toBe(0.995439);
    expect(at("reel", 20)).toBe(0.995439);
    expect(at("hands", 1, 4)).toBe(0.983735);
    expect(at("times", 3)).toBeCloseTo(0.995439 * 1.0027778, 6);
    expect([3, 5, 10].map((n) => at("carry", n))).toEqual([1.004454, 1.005489, 1.005695]);
  });

  it("names every pay table so that no two of a game look the same", () => {
    expect(tableName("9-6")).toBe("9/6");
    expect(tableName("16-8-5-r100")).toBe("16/8/5, royal 100");
    for (const g of GAMES) expect(new Set(g.tables.map((t) => tableName(t.id))).size).toBe(g.tables.length);
  });

  it("lights only the cards that win", () => {
    const jacks = gameOf("jacks-or-better")!, wild = gameOf("deuces-wild")!, joker = gameOf("joker-poker")!;
    expect(winningCards(jacks, [9, 22, 0, 1, 2])).toEqual([0, 1]);
    expect(winningCards(jacks, [0, 13, 1, 3, 6])).toEqual([]);
    expect(winningCards(wild, [0, 5, 18, 7, 21])).toHaveLength(3);
    expect(winningCards(joker, [52, 11, 1, 2, 19])).toEqual([0, 1]);
  });
});
