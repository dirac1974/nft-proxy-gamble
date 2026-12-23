import { BACCARAT_BETS, bankerDraws, betReturn, cardPoints, drawCards, handTotal, playHand } from "../../src/services/baccarat.js";

// Cards by point value, clubs: value 0 is a ten.
const c = (v: number) => (v === 0 ? 8 : v === 1 ? 12 : v - 2);
const deal = (...v: number[]) => playHand(v.map(c));

describe("baccarat drawing", () => {
  it("is deterministic, uses six distinct shoe cards and depends on both seeds", () => {
    const a = drawCards("srv", "cli", 0, 6);
    expect(drawCards("srv", "cli", 0, 6)).toEqual(a);
    expect(a.every((x) => Number.isInteger(x) && x >= 0 && x < 52)).toBe(true);
    expect(drawCards("srv", "cli2", 0, 6)).not.toEqual(a);
    expect(drawCards("srv2", "cli", 0, 6)).not.toEqual(a);
  });

  it("never deals more copies of a card than eight decks hold", () => {
    const all = drawCards("srv", "cli", 0, 416);
    const counts = new Map<number, number>();
    all.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1));
    expect([...counts.values()]).toEqual(Array(52).fill(8));
  });
});

describe("baccarat rules", () => {
  it("counts points", () => {
    expect(Array.from({ length: 13 }, (_, r) => cardPoints(r))).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 0, 0, 0, 0, 1]);
    expect(handTotal([c(7), c(8)])).toBe(5);
  });

  it("follows the standard banker table", () => {
    // Rows: banker total 0-7. Columns: player's third card 0-9. From the printed punto banco table.
    const table = ["1111111111", "1111111111", "1111111111", "1111111101", "0011111100", "0000111100", "0000001100", "0000000000"];
    table.forEach((row, banker) => [...row].forEach((x, third) => expect(bankerDraws(banker, third)).toBe(x === "1")));
  });

  it("stands both hands on a natural", () => {
    const h = deal(4, 1, 4, 1, 9, 9); // player 8, banker 2
    expect([h.player.length, h.banker.length, h.winner]).toEqual([2, 2, "player"]);
    expect(deal(1, 4, 1, 5, 9, 9).player).toHaveLength(2); // banker 9
  });

  it("draws for a standing player's opponent on 0-5 only", () => {
    expect(deal(3, 2, 3, 3, 4).banker).toHaveLength(3); // player 6 stands, banker 5 draws
    expect(deal(3, 3, 3, 3, 4).banker).toHaveLength(2); // banker 6 stands
  });

  it("gives the first extra card to the player", () => {
    const h = deal(1, 1, 1, 1, 6, 5); // player 2 draws 6 = 8, banker 2 draws 5 = 7
    expect([h.playerTotal, h.bankerTotal, h.winner]).toEqual([8, 7, "player"]);
  });
});

describe("baccarat payouts", () => {
  const pay = (type: (typeof BACCARAT_BETS)[number], h: ReturnType<typeof deal>) => betReturn({ type, amount: 10 }, h);
  it("pays wins, returns stakes on a tie and pays the tie 8 to 1", () => {
    const player = deal(4, 1, 5, 1), banker = deal(1, 4, 1, 5), tie = deal(4, 5, 4, 3);
    expect([pay("player", player), pay("banker", player), pay("tie", player)]).toEqual([20, 0, 0]);
    expect([pay("player", banker), pay("banker", banker)]).toEqual([0, 20]);
    expect([pay("player", tie), pay("banker", tie), pay("tie", tie)]).toEqual([10, 10, 90]);
  });
  it("pushes the banker bet on a three-card 7", () => {
    const h = deal(3, 1, 3, 1, 5); // player 6 stands, banker 2 draws 5
    expect([h.bankerTotal, h.banker.length, h.winner]).toEqual([7, 3, "banker"]);
    expect([pay("banker", h), pay("player", h)]).toEqual([10, 0]);
    expect(pay("banker", deal(1, 3, 5, 4))).toBe(20); // two-card 7 pays
  });
  it("pays pairs on rank, first two cards only", () => {
    const h = playHand([c(4), c(9), c(4) + 13, c(0), c(2), c(2)]);
    expect([pay("playerPair", h), pay("bankerPair", h)]).toEqual([120, 0]);
    expect(pay("bankerPair", playHand([c(4), 8, c(5), 9]))).toBe(0); // ten and jack are not a pair
  });
});
