import { GAMES } from "../../src/videopoker/catalogue.js";
import { carryReturn, countDeals, tableMath } from "../../src/videopoker/analyse.js";
import { RETURNS } from "../../src/videopoker/returns.js";

/** Recompute the returns of every third game, from the `part`-th on. Three test files share the work, so Jest runs them side by side. */
export function checkReturns(part: 0 | 1 | 2): void {
  describe.each(GAMES.filter((_, i) => i % 3 === part).map((g) => [g.name, g] as const))("%s", (_name, game) => {
    it("returns with perfect play exactly what is stored and what is published", () => {
      const deals = countDeals(game);
      for (const table of game.tables) {
        const math = tableMath(deals, table), stored = RETURNS[game.id]![table.id]!;
        expect([game.id, table.id, math.rtp.toFixed(6)]).toEqual([game.id, table.id, table.published.toFixed(6)]);
        expect(stored.rtp).toBeCloseTo(math.rtp, 6);
        expect(stored.sd).toBeCloseTo(math.sd, 5);
        expect(stored.hit).toBeCloseTo(math.chance.reduce((a, c) => a + c, 0), 5);
        expect(stored.short).toBeCloseTo(tableMath(deals, table, 1).rtp, 6);
      }
      if (game.carry) expect(RETURNS[game.id]![game.start]!.carry![0]).toBeCloseTo(carryReturn(deals, game.tables.find((t) => t.id === game.start)!, 3), 5);
    });
  });
}
