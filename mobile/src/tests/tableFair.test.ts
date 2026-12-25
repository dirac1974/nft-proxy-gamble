import vectors from "./tableVectors.json"; // written by the server's own engines
import { baccaratReturn, drawBaccaratCards, playBaccaratHand, verifyBaccarat, type BaccaratBet } from "@/services/baccaratFair";
import { derbyReturn, raceCard, raceFinish, returnPer10, verifyDerby, type DerbyBet } from "@/services/derbyFair";
import { LAPS, lapsAt, racePlan, trackPoint } from "@/components/derby/race";

describe("server parity", () => {
  it.each(vectors)("$serverSeed", (v) => {
    expect(playBaccaratHand(drawBaccaratCards(v.serverSeed, v.clientSeed, 0))).toEqual(v.hand);
    const weights = raceCard(v.hash, v.clientSeed, 0);
    expect(weights).toEqual(v.weights);
    expect(raceFinish(v.serverSeed, v.clientSeed, 0, weights)).toEqual(v.finish);
    expect(returnPer10("quinella", [1, 2], weights)).toBe(v.quinella12);
    expect(returnPer10("exacta", [6, 5], weights)).toBe(v.exacta65);
  });
});

const v = vectors[0]!;
const base = { serverSeed: v.serverSeed, serverSeedHash: v.hash, clientSeed: v.clientSeed, nonce: 0 };

describe("verification", () => {
  it("baccarat: accepts an honest hand, rejects a changed card, payout or seed", () => {
    const hand = playBaccaratHand(v.hand.player.length ? drawBaccaratCards(v.serverSeed, v.clientSeed, 0) : []);
    const bets: BaccaratBet[] = [{ type: "player", amount: 10 }, { type: "tie", amount: 5 }];
    const pays = bets.map((b) => baccaratReturn(b, hand));
    const r = { ...base, ...hand, results: pays.map((payout) => ({ payout })), totalReturn: pays[0]! + pays[1]! };
    const ok = { seedHashMatches: true, outcomeMatches: true, payoutMatches: true };
    expect(verifyBaccarat(r, bets)).toEqual(ok);
    expect(verifyBaccarat({ ...r, player: [r.player[0]! + 1, ...r.player.slice(1)] }, bets).outcomeMatches).toBe(false);
    expect(verifyBaccarat({ ...r, totalReturn: r.totalReturn + 1 }, bets).payoutMatches).toBe(false);
    expect(verifyBaccarat({ ...r, serverSeed: "other" }, bets).seedHashMatches).toBe(false);
  });

  it("derby: also rejects odds that differ from the card the player saw", () => {
    const bets: DerbyBet[] = [{ type: "win", horses: [v.finish[0]!], amount: 30 }, { type: "exacta", horses: [v.finish[1]!, v.finish[0]!], amount: 10 }];
    const pays = bets.map((b) => derbyReturn(b, v.weights, v.finish));
    expect(pays).toEqual([3 * (1200 / v.weights[v.finish[0]! - 1]!), 0]);
    const r = { ...base, weights: v.weights, finish: v.finish, results: pays.map((payout) => ({ payout })), totalReturn: pays[0]! };
    expect(verifyDerby(r, bets, v.weights)).toEqual({ seedHashMatches: true, outcomeMatches: true, payoutMatches: true });
    expect(verifyDerby(r, bets, [...v.weights].reverse()).outcomeMatches).toBe(false);
    expect(verifyDerby({ ...r, finish: [...v.finish].reverse() }, bets, v.weights).outcomeMatches).toBe(false);
    expect(verifyDerby({ ...r, results: [{ payout: 0 }, { payout: 0 }], totalReturn: 0 }, bets, v.weights).payoutMatches).toBe(false);
  });
});

describe("race animation", () => {
  it.each(vectors.slice(0, 25).map((x, i) => [x.finish.join(""), x.finish, i * 41] as const))("%s: ends in the drawn order and never runs backwards", (_n, finish, salt) => {
    const plans = racePlan(finish, salt);
    // Crossing order is the finishing order.
    const byHome = [1, 2, 3, 4, 5, 6].sort((a, b) => plans[a - 1]!.home - plans[b - 1]!.home);
    expect(byHome).toEqual(finish);
    plans.forEach((p) => {
      let prev = lapsAt(p, 0);
      expect(prev).toBeCloseTo(0, 6);
      for (let t = 0.001; t <= 1.0001; t += 0.001) {
        const now = lapsAt(p, Math.min(1, t));
        expect(now).toBeGreaterThanOrEqual(prev - 1e-9);
        if (t < p.home - 0.001) expect(now).toBeLessThan(LAPS + 1e-9); // nobody crosses early
        prev = now;
      }
      expect(lapsAt(p, p.home)).toBeCloseTo(LAPS, 6);
    });
    // Still in that order when they pull up.
    expect([1, 2, 3, 4, 5, 6].sort((a, b) => lapsAt(plans[b - 1]!, 1) - lapsAt(plans[a - 1]!, 1))).toEqual(finish);
  });

  it("keeps every horse on the track and runs left to right past the post", () => {
    for (let lane = 0; lane < 6; lane++) {
      for (let l = 0; l < 1; l += 0.01) {
        const p = trackPoint(l, lane, 350, 196);
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(350);
      }
      expect(trackPoint(0, lane, 350, 196).heading).toBeGreaterThan(0.8);
      expect(trackPoint(0.02, lane, 350, 196).x).toBeGreaterThan(trackPoint(0, lane, 350, 196).x);
    }
  });
});
