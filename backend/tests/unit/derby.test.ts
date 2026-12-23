import { DerbyBetError, FIELDS, FIELD_TOTAL, HORSES, checkBet, derbyBetReturn, raceCard, raceFinish, returnPer10, type DerbyBet } from "../../src/services/derby.js";

const pairs = Array.from({ length: HORSES }, (_, i) => i + 1).flatMap((a, _i, all) => all.filter((b) => b !== a).map((b) => [a, b]));
/** Chance that horse a wins and b is second. */
const exactaP = (w: readonly number[], a: number, b: number) => ((w[a - 1] / FIELD_TOTAL) * w[b - 1]) / (FIELD_TOTAL - w[a - 1]);

describe("derby fields", () => {
  it.each(FIELDS.map((f) => [f.join(), f] as const))("%s: win bets pay back exactly 96%", (_n, f) => {
    expect(f.reduce((a, b) => a + b, 0)).toBe(FIELD_TOTAL);
    f.forEach((w, i) => {
      expect(Number.isInteger(returnPer10("win", [i + 1], f))).toBe(true);
      expect(w * returnPer10("win", [i + 1], f)).toBe(1200); // w/125 * r/10 = 0.96
    });
  });

  it("no quinella or exacta pays back more than 96% or less than 94%", () => {
    for (const f of FIELDS) {
      for (const [a, b] of pairs) {
        const e = (exactaP(f, a, b) * returnPer10("exacta", [a, b], f)) / 10;
        const q = ((exactaP(f, a, b) + exactaP(f, b, a)) * returnPer10("quinella", [a, b], f)) / 10;
        for (const rtp of [e, q]) {
          expect(rtp).toBeLessThanOrEqual(0.96 + 1e-12);
          expect(rtp).toBeGreaterThan(0.94);
        }
        expect(returnPer10("quinella", [a, b], f)).toBe(returnPer10("quinella", [b, a], f));
      }
    }
  });
});

describe("derby draw", () => {
  it("shuffles one of the fields into lanes, from public values only", () => {
    const sorted = (w: readonly number[]) => [...w].sort((a, b) => b - a).join();
    const legal = new Set(FIELDS.map(sorted));
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const w = raceCard("0xhash", `c${i}`, 0);
      expect(legal.has(sorted(w))).toBe(true);
      seen.add(sorted(w));
    }
    expect(seen.size).toBe(FIELDS.length);
  });

  it("returns every horse once, and favours heavier horses", () => {
    const w = FIELDS[2];
    const wins = Array(HORSES).fill(0);
    for (let i = 0; i < 4000; i++) {
      const order = raceFinish(`s${i}`, "c", 0, w);
      expect([...order].sort()).toEqual([1, 2, 3, 4, 5, 6]);
      wins[order[0] - 1]++;
    }
    wins.forEach((n, i) => {
      const p = w[i] / FIELD_TOTAL;
      expect(Math.abs(n - 4000 * p)).toBeLessThan(4.5 * Math.sqrt(4000 * p * (1 - p)));
    });
  });
});

describe("derby bets", () => {
  const w = FIELDS[0]; // 30 24 24 20 15 12
  const finish = [2, 5, 1, 3, 4, 6];
  const pay = (type: DerbyBet["type"], horses: number[], amount = 20) => derbyBetReturn({ type, horses, amount }, w, finish);
  it("settles each kind", () => {
    expect(pay("win", [2])).toBe(100); // 5.0 times the stake
    expect(pay("win", [5])).toBe(0);
    expect(pay("quinella", [5, 2])).toBe(2 * returnPer10("quinella", [2, 5], w));
    expect(pay("quinella", [2, 1])).toBe(0);
    expect(pay("exacta", [2, 5])).toBe(2 * returnPer10("exacta", [2, 5], w));
    expect(pay("exacta", [5, 2])).toBe(0);
  });
  it.each<[string, DerbyBet]>([
    ["too many horses", { type: "win", horses: [1, 2], amount: 10 }],
    ["the same horse twice", { type: "quinella", horses: [3, 3], amount: 10 }],
    ["a horse that is not running", { type: "exacta", horses: [1, 7], amount: 10 }],
    ["an amount that is not a multiple of ten", { type: "win", horses: [1], amount: 15 }],
  ])("refuses %s", (_n, bet) => expect(() => checkBet(bet)).toThrow(DerbyBetError));
});
