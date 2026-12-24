import request from "supertest";
import { keccak256, toUtf8Bytes } from "ethers";
import { createApp } from "../../src/app.js";
import { drawCards, playHand } from "../../src/services/baccarat.js";
import { raceCard, raceFinish } from "../../src/services/derby.js";
import { loadSlotLibrary, resolveSlot } from "../../src/slotgames/library.js";
import { LICENSED, prisma, setupTestDb, signIn, teardownTestDb, type TestPlayer } from "./setup.js";

const app = createApp();
let p: TestPlayer;
const balance = async () => (await prisma.user.findUniqueOrThrow({ where: { id: p.userId } })).coinBalance;

beforeAll(setupTestDb);
beforeEach(async () => {
  p = await signIn(app, { coinBalance: 1000, ...LICENSED });
});
afterAll(teardownTestDb);

const GAMES = {
  baccarat: [{ type: "banker", amount: 20 }, { type: "tie", amount: 5 }],
  derby: [{ type: "win", horses: [3], amount: 20 }, { type: "exacta", horses: [3, 1], amount: 10 }],
  "slot-games/tidepool_treasure": [{ amount: 40 }],
};
const tidepool = loadSlotLibrary().find((s) => s.id === "tidepool_treasure")!;

describe.each(Object.entries(GAMES))("%s", (game, bets) => {
  const start = async () => (await p.post(`/${game}/start-session`)).body;
  const play = (sessionId: string, b: object[] = bets) => p.post(`/${game}/play`, { sessionId, bets: b });
  const wagered = bets.reduce((a, b) => a + b.amount, 0);

  it("settles, reveals a seed that reproduces the result, and records the round", async () => {
    const s = await start();
    expect(s.serverSeed).toBeUndefined();
    const { status, body } = await play(s.sessionId);
    expect(status).toBe(200);
    expect(keccak256(toUtf8Bytes(body.serverSeed))).toBe(s.serverSeedHash);
    if (game === "baccarat") {
      expect(body).toMatchObject(playHand(drawCards(body.serverSeed, body.clientSeed, 0, 6)));
    } else if (game.startsWith("slot-games")) {
      expect(s.configHash).toBe(tidepool.configHash); // the rules, fixed before betting
      expect(body.round).toEqual(resolveSlot(tidepool, 40, body.serverSeed, body.clientSeed, 0));
    } else {
      expect(s.weights).toEqual(raceCard(s.serverSeedHash, s.clientSeed, 0)); // shown before betting
      expect(body.weights).toEqual(s.weights);
      expect(body.finish).toEqual(raceFinish(body.serverSeed, body.clientSeed, 0, s.weights));
    }
    expect(body.totalWagered).toBe(wagered);
    expect(body.totalReturn).toBe(body.results.reduce((a: number, r: { payout: number }) => a + r.payout, 0));
    expect(await balance()).toBe(1000 - wagered + body.totalReturn);
    expect(body.coinBalance).toBe(await balance());
    expect(await prisma.settledRound.findUniqueOrThrow({ where: { sessionId: s.sessionId } })).toMatchObject({ gameType: s.gameType, stake: wagered, payout: body.totalReturn });
  });

  it("plays once, even when ten requests race", async () => {
    const s = await start();
    const codes = (await Promise.all(Array.from({ length: 10 }, () => play(s.sessionId)))).map((r) => r.status).sort();
    expect(codes).toEqual([200, ...Array(9).fill(409)]);
    expect(await prisma.settledRound.count({ where: { userId: p.userId } })).toBe(1);
    expect(await prisma.transaction.count({ where: { userId: p.userId, type: "GAME_LOSS" } })).toBe(1);
  });

  it("cannot spend coins twice across parallel sessions", async () => {
    await prisma.user.update({ where: { id: p.userId }, data: { coinBalance: wagered } });
    const sessions = [];
    for (let i = 0; i < 4; i++) sessions.push(await start());
    const rs = await Promise.all(sessions.map((s) => play(s.sessionId)));
    const returned = rs.filter((r) => r.status === 200).reduce((a, r) => a + r.body.netProfit, 0);
    expect(rs.every((r) => [200, 402].includes(r.status))).toBe(true);
    expect(await balance()).toBe(wagered + returned);
    expect(await balance()).toBeGreaterThanOrEqual(0);
  });

  it("leaves the session playable after a refused bet", async () => {
    const s = await start();
    await prisma.user.update({ where: { id: p.userId }, data: { coinBalance: 1 } });
    expect((await play(s.sessionId)).status).toBe(402);
    expect(await balance()).toBe(1);
    await prisma.user.update({ where: { id: p.userId }, data: { coinBalance: 1000 } });
    expect((await play(s.sessionId)).status).toBe(200);
  });

  it("refuses another player's session, another game's session and unlicensed players", async () => {
    const s = await start();
    const other = await signIn(app, { coinBalance: 1000, ...LICENSED });
    expect((await other.post(`/${game}/play`, { sessionId: s.sessionId, bets })).status).toBe(404);
    const roulette = (await p.post("/roulette/start-session")).body;
    expect((await play(roulette.sessionId)).status).toBe(409);
    expect((await p.post("/roulette/spin", { sessionId: s.sessionId, bets: [{ type: "red", amount: 1 }] })).status).toBe(409);
    const unchecked = await signIn(app, { coinBalance: 1000 });
    expect((await unchecked.post(`/${game}/start-session`)).status).toBe(403);
  });
});

it.each([
  ["baccarat", "a repeated bet", [{ type: "tie", amount: 1 }, { type: "tie", amount: 1 }]],
  ["baccarat", "a negative bet", [{ type: "player", amount: -5 }]],
  ["baccarat", "too much in total", [{ type: "player", amount: 900 }, { type: "tie", amount: 200 }]],
  ["derby", "one horse twice", [{ type: "exacta", horses: [2, 2], amount: 10 }]],
  ["derby", "a part-step amount", [{ type: "win", horses: [2], amount: 5 }]],
  ["slot-games/tidepool_treasure", "a bet the game does not offer", [{ amount: 30 }]],
  ["slot-games/tidepool_treasure", "two bets at once", [{ amount: 20 }, { amount: 20 }]],
  ["derby", "too much in total", [{ type: "win", horses: [1], amount: 600 }, { type: "win", horses: [2], amount: 500 }]],
])("%s refuses %s without touching the balance", async (game, _what, bets) => {
  const s = (await p.post(`/${game}/start-session`)).body;
  expect((await p.post(`/${game}/play`, { sessionId: s.sessionId, bets })).status).toBe(400);
  expect(await balance()).toBe(1000);
});

it("lists the slot folders with their rules and pictures", async () => {
  const { games } = (await request(app).get("/slot-games")).body;
  expect(games).toContainEqual(expect.objectContaining({ id: "tidepool_treasure", minBet: 20, maxBet: 200 }));
  const detail = (await request(app).get("/slot-games/tidepool_treasure")).body;
  expect(keccak256(toUtf8Bytes(detail.config))).toBe(detail.configHash);
  const art = await request(app).get("/slot-games/tidepool_treasure/art/sym_turtle");
  expect(art.headers["content-type"]).toMatch("image/svg+xml");
  expect(art.headers["content-security-policy"]).toMatch("sandbox");
  for (const bad of ["nothing", "..%2f..%2fgame.json", "%2e%2e%2fgame_config.json"]) expect((await request(app).get(`/slot-games/tidepool_treasure/art/${bad}`)).status).toBe(404);
  expect((await request(app).get("/slot-games/no_such_game")).status).toBe(404);
});
