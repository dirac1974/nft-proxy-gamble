import { Wallet } from "ethers";
import request from "supertest";
import { createApp } from "../../src/app";
import { gameOf, readPlayId, drawRound, rulesFor } from "../../src/videopoker/engine";
import { GAMES } from "../../src/videopoker/catalogue";
import { generateDeck, picker } from "../../src/services/videoPoker";
import { LICENSED, prisma, setupTestDb, teardownTestDb } from "./setup";

const app = createApp();
type Body = Record<string, any>;
interface Player { id: string; address: string; get: (path: string) => request.Test; post: (path: string, body?: object) => request.Test; put: (path: string, body?: object) => request.Test }

async function signUp(data: object = {}): Promise<Player> {
  const w = Wallet.createRandom();
  const { nonce } = (await request(app).get(`/auth/nonce?address=${w.address}`)).body as { nonce: string };
  const { token, userId } = (await request(app).post("/auth/verify").send({ address: w.address, signature: await w.signMessage(nonce) })).body as { token: string; userId: string };
  await prisma.user.update({ where: { id: userId }, data: { coinBalance: 100_000, ...LICENSED, ...data } });
  const as = (r: request.Test) => r.set({ Authorization: `Bearer ${token}` });
  return { id: userId, address: w.address.toLowerCase(), get: (p) => as(request(app).get(p)), post: (p, b = {}) => as(request(app).post(p)).send(b), put: (p, b = {}) => as(request(app).put(p)).send(b) };
}
const balance = async (p: Player) => (await prisma.user.findUniqueOrThrow({ where: { id: p.id } })).coinBalance;
const HOLD = [true, false, true, false, false];

/** Start and deal. */
async function deal(p: Player, bet: object): Promise<{ start: Body; dealt: Body }> {
  const start = await p.post("/game/start-session", { coins: 5, ...bet });
  expect([start.status, start.body.error]).toEqual([201, undefined]);
  const dealt = await p.post("/game/deal", { sessionId: start.body.sessionId });
  expect([dealt.status, dealt.body.error]).toEqual([200, undefined]);
  return { start: start.body, dealt: dealt.body };
}
const draw = (p: Player, sessionId: string, holds = HOLD) => p.post("/game/draw", { sessionId, holds });

let player: Player, admin: Player;
beforeAll(async () => {
  await setupTestDb();
  [player, admin] = [await signUp(), await signUp({ isAdmin: true })];
});
beforeEach(async () => {
  await prisma.pokerSetting.deleteMany();
  await prisma.pokerCarry.deleteMany();
});
afterAll(() => teardownTestDb());

describe("playing", () => {
  it.each([
    ["one hand", { game: "bonus-poker" }, 5],
    ["ten hands", { game: "deuces-wild", lines: 10, coinValue: 5 }, 250],
    ["a hundred hands", { game: "double-double-bonus", lines: 100 }, 500],
    ["a deck with jokers", { game: "double-joker", lines: 3, coins: 2 }, 6],
    ["Reel Poker", { game: "joker-poker", mode: "reel", lines: 20 }, 100],
    ["Lucky Times", { game: "all-american", mode: "times", lines: 5 }, 30],
    ["Carry X", { game: "triple-double-bonus", mode: "carry", lines: 5 }, 50],
  ])("%s: takes the stake, pays the total of the lines, and the seed proves every card", async (_name, bet, stake) => {
    const before = await balance(player);
    const { start, dealt } = await deal(player, bet);
    expect(start.stake).toBe(stake);
    expect(await balance(player)).toBe(before - stake);

    const res = await draw(player, start.sessionId);
    expect(res.status).toBe(200);
    const b = res.body as Body;
    expect(b.payout).toBe(b.lines.reduce((a: number, l: Body) => a + l.win, 0));
    expect(await balance(player)).toBe(before - stake + b.payout);

    const play = readPlayId(start.gameType)!, rules = rulesFor(play)!;
    const deck = generateDeck(b.serverSeed, start.clientSeed, 0, rules.game.deck);
    expect(dealt.dealtCards).toEqual(deck.slice(0, 5));
    const again = drawRound(rules, deck, HOLD, dealt.times, picker(b.serverSeed, start.clientSeed, 0));
    expect(b.lines).toEqual(again.lines.map((l) => ({ cards: l.cards, rank: rules.game.rows[l.row]?.code ?? "LOSE", times: l.times, win: l.win, next: l.next })));
    expect(b.window).toEqual(again.window);

    const row = await prisma.settledRound.findUniqueOrThrow({ where: { sessionId: start.sessionId } });
    expect(row).toMatchObject({ gameType: start.gameType, stake, payout: b.payout });
    expect((await draw(player, start.sessionId)).status).toBe(409);
  });

  it("refuses bets that are not on offer", async () => {
    for (const bad of [{ lines: 2 }, { coins: 6 }, { coinValue: 3 }, { mode: "carry", lines: 1 }, { mode: "carry", lines: 3, game: "all-american" }, { mode: "times", coins: 4, lines: 3 }, { lines: 100, coinValue: 5 }, { game: "nope" }]) {
      expect([bad, (await player.post("/game/start-session", { coins: 5, ...bad })).status]).toEqual([bad, 400]);
    }
  });

  it("gives back a hand that was dealt but not finished", async () => {
    const p = await signUp();
    expect((await p.get("/game/open")).body).toEqual({ hand: null });
    const { start, dealt } = await deal(p, { game: "deuces-wild", lines: 3 });
    const { hand } = (await p.get("/game/open")).body as { hand: Body };
    expect(hand).toMatchObject({ sessionId: start.sessionId, game: "deuces-wild", mode: "hands", lines: 3, coins: 5, coinValue: 1, stake: 15, dealtCards: dealt.dealtCards, times: [1, 1, 1], serverSeedHash: start.serverSeedHash });
    expect(JSON.stringify(hand)).not.toMatch(/serverSeed"/);
    expect((await player.get("/game/open")).body).toEqual({ hand: null });
    await draw(p, start.sessionId);
    expect((await p.get("/game/open")).body).toEqual({ hand: null });
  });

  it("repeats the answer of a finished hand to its player only, and pays nothing again", async () => {
    const { start } = await deal(player, { game: "double-joker", mode: "reel", lines: 9 });
    const early = await player.get(`/game/settled/${start.sessionId}`);
    expect(early.status).toBe(409);
    expect(JSON.stringify(early.body)).not.toContain("serverSeed");
    const first = (await draw(player, start.sessionId)).body as Body;
    const after = await balance(player);
    const again = await player.get(`/game/settled/${start.sessionId}`);
    expect(again.status).toBe(200);
    for (const k of ["holds", "rank", "payout", "lines", "window", "serverSeed", "drawnCards"]) expect([k, again.body[k]]).toEqual([k, first[k]]);
    expect(await balance(player)).toBe(after);
    expect((await admin.get(`/game/settled/${start.sessionId}`)).status).toBe(404);
    // A session that was started but not dealt has a seed worth hiding too.
    const fresh = await player.post("/game/start-session", { coins: 1 });
    expect((await player.get(`/game/settled/${fresh.body.sessionId}`)).status).toBe(409);
  });
});

describe("Carry X", () => {
  const bet = { mode: "carry", lines: 3 };
  const waiting = async (p: Player, coinValue = 1) => ((await p.get(`/game/carry?game=jacks-or-better&lines=3&coinValue=${coinValue}`)).body as { times: number[] }).times;

  it("uses what the last hands left, once, and leaves what these hands earn", async () => {
    await prisma.pokerCarry.create({ data: { userId: player.id, key: "jacks-or-better:3:1", times: [12, 4, 1] } });
    expect(await waiting(player)).toEqual([12, 4, 1]);
    expect(await waiting(player, 5)).toEqual([1, 1, 1]); // another coin value is another machine
    const { start, dealt } = await deal(player, bet);
    expect(dealt.times).toEqual([12, 4, 1]);
    expect(await waiting(player)).toEqual([1, 1, 1]);
    const { lines } = (await draw(player, start.sessionId)).body as { lines: Body[] };
    expect(lines.map((l) => l.times)).toEqual([12, 4, 1]);
    expect(await waiting(player)).toEqual(lines.map((l) => l.next));
  });

  it("cannot be used by two hands dealt at the same moment", async () => {
    const p = await signUp();
    await prisma.pokerCarry.create({ data: { userId: p.id, key: "jacks-or-better:3:1", times: [12, 12, 12] } });
    const starts = [];
    for (let i = 0; i < 4; i++) starts.push((await p.post("/game/start-session", { coins: 5, ...bet })).body as Body);
    const dealt = await Promise.all(starts.map((s) => p.post("/game/deal", { sessionId: s.sessionId })));
    expect(dealt.map((d) => d.status)).toEqual([200, 200, 200, 200]);
    expect(dealt.filter((d) => (d.body as Body).times[0] === 12)).toHaveLength(1);
  });

  it("stays with the player it belongs to", async () => {
    const other = await signUp();
    await prisma.pokerCarry.create({ data: { userId: player.id, key: "jacks-or-better:3:1", times: [9, 9, 9] } });
    expect(await waiting(other)).toEqual([1, 1, 1]);
    expect((await deal(other, bet)).dealt.times).toEqual([1, 1, 1]);
    expect((await request(app).get("/game/carry?game=jacks-or-better&lines=3&coinValue=1")).status).toBe(401);
  });
});

describe("the operator's pay tables", () => {
  const offered = async () => ((await request(app).get("/game/poker")).body as { games: Record<string, { table: string; open: boolean }> }).games;

  it("start with one open table per game, for anyone to see", async () => {
    const games = await offered();
    expect(Object.keys(games)).toHaveLength(GAMES.length);
    expect(games["deuces-wild"]).toEqual({ table: gameOf("deuces-wild")!.start, open: true });
  });

  it("only an administrator can see or change them", async () => {
    expect((await player.get("/admin/me")).body).toEqual({ isAdmin: false });
    expect((await player.get("/admin/video-poker")).status).toBe(403);
    expect((await player.put("/admin/video-poker/jacks-or-better", { table: "6-5" })).status).toBe(403);
    expect((await player.post("/admin/video-poker/return", { target: 0.95 })).status).toBe(403);
    expect((await request(app).put("/admin/video-poker/jacks-or-better").send({ table: "6-5" })).status).toBe(401);
    expect((await offered())["jacks-or-better"]!.table).toBe("9-6");
    expect((await admin.get("/admin/me")).body).toEqual({ isAdmin: true });
  });

  it("hold from the next deal on; a hand already dealt is paid by the table it was dealt under", async () => {
    const before = await deal(player, {});
    const waiting = (await player.post("/game/start-session", { coins: 5 })).body as Body; // opened, not dealt
    expect((await admin.put("/admin/video-poker/jacks-or-better", { table: "6-5" })).status).toBe(200);

    expect(before.start.gameType).toContain(":9-6:");
    expect((await draw(player, before.start.sessionId)).status).toBe(200);
    const kept = await player.post("/game/deal", { sessionId: waiting.sessionId });
    expect([kept.status, kept.body.code]).toEqual([409, "PAY_TABLE_CHANGED"]);
    const old = await player.post("/game/start-session", { coins: 5, table: "9-6" });
    expect([old.status, old.body.code]).toEqual([409, "PAY_TABLE_CHANGED"]);
    expect((await deal(player, { table: "6-5" })).start.gameType).toContain(":6-5:");
  });

  it("can close a game", async () => {
    await admin.put("/admin/video-poker/triple-bonus", { open: false });
    const res = await player.post("/game/start-session", { coins: 5, game: "triple-bonus" });
    expect([res.status, res.body.code]).toEqual([409, "GAME_CLOSED"]);
    expect((await offered())["triple-bonus"]!.open).toBe(false);
    await admin.put("/admin/video-poker/triple-bonus", { open: true });
    await deal(player, { game: "triple-bonus" });
  });

  it("refuses tables that are not in the catalogue", async () => {
    expect((await admin.put("/admin/video-poker/jacks-or-better", { table: "25-16-10" })).status).toBe(400);
    expect((await admin.put("/admin/video-poker/nope", { table: "9-6" })).status).toBe(404);
    expect((await admin.put("/admin/video-poker/jacks-or-better", {})).status).toBe(400);
    expect((await admin.post("/admin/video-poker/return", { target: 2 })).status).toBe(400);
  });

  it("can be set for every game at once by return, and every change is on record", async () => {
    await prisma.adminAuditLog.deleteMany();
    const { games } = (await admin.post("/admin/video-poker/return", { target: 0.975 })).body as { games: Record<string, { table: string }> };
    expect(games["jacks-or-better"]!.table).toBe("8-5");
    expect(games["bonus-poker"]!.table).toBe("6-5");
    const { history } = (await admin.get("/admin/video-poker")).body as { history: Body[] };
    expect(history.find((h) => h.game === "jacks-or-better")).toMatchObject({ by: admin.address.toLowerCase(), from: { table: "9-6", open: true }, to: { table: "8-5", open: true } });
    const rows = await prisma.adminAuditLog.count();
    await admin.post("/admin/video-poker/return", { target: 0.975 }); // nothing left to change
    expect(await prisma.adminAuditLog.count()).toBe(rows);
  });
});

it("a hand cannot be dealt or drawn by someone else, or through another game", async () => {
  const other = await signUp();
  const { start } = await deal(player, {});
  expect((await draw(other, start.sessionId)).status).toBe(404);
  expect((await player.post("/roulette/spin", { sessionId: start.sessionId, bets: [{ type: "red", amount: 1 }] })).status).toBe(409);
});
