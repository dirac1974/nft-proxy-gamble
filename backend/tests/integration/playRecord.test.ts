import { keccak256, toUtf8Bytes } from "ethers";
import request from "supertest";
import { createApp } from "../../src/app";
import { canonicalJson, type PlayRecord } from "../../src/services/playRecord";
import { GAMES, rng, type Played } from "../helpers/play";
import { LICENSED, prisma, setupTestDb, signIn, teardownTestDb, type TestPlayer } from "./setup";

const app = createApp();
beforeAll(() => setupTestDb());
afterAll(() => teardownTestDb());

const cashOut = async (p: TestPlayer, coins: number): Promise<string> => {
  const res = await p.post("/wallet/cashout", { coinsToCashout: coins });
  expect(res.status).toBe(202);
  return res.body.voucherId as string;
};

// Written here rather than imported, so a bug in canonicalJson cannot hide itself.
function sortedJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(sortedJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `"${k}":${sortedJson(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

async function recordOf(voucherId: string): Promise<{ record: PlayRecord; recordHash: string; canonical: string }> {
  const { recordHash } = await prisma.voucherRecord.findUniqueOrThrow({ where: { voucherId } });
  const res = await request(app).get(`/vouchers/${recordHash}/record`); // public: no token
  expect(res.status).toBe(200);
  return res.body;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function expectRounds(record: PlayRecord, played: Played[]): void {
  const key = (r: { id: string }) => r.id;
  expect(new Map(record.rounds.map((r) => [key(r), r])).size).toBe(record.rounds.length);
  expect([...record.rounds].sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ settledAt: _s, ...r }) => r)).toEqual(
    played
      .map((p) => ({ id: p.sessionId, gameType: p.gameType, stake: p.stake, payout: p.payout, serverSeedHash: p.serverSeedHash, clientSeed: p.clientSeed }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
  );
  const staked = sum(played.map((p) => p.stake));
  const won = sum(played.map((p) => p.payout));
  expect(record.totals).toEqual({ rounds: played.length, staked, won, net: won - staked });
  for (const g of record.games) {
    const of = played.filter((p) => p.gameType === g.gameType);
    expect(g).toEqual({ gameType: g.gameType, rounds: of.length, staked: sum(of.map((p) => p.stake)), won: sum(of.map((p) => p.payout)) });
  }
  expect(record.games.map((g) => g.gameType)).toEqual([...new Set(played.map((p) => p.gameType))].sort());
  for (const r of record.rounds) {
    expect(r.settledAt >= record.period.from && r.settledAt < record.period.to).toBe(true);
  }
}

describe("play record", () => {
  it("reconciles with the ledger over random rounds of every game, purchases and two cash-outs", async () => {
    const seed = Number(process.env.PLAY_SEED ?? Date.now() % 1_000_000);
    console.info(`[playRecord] PLAY_SEED=${seed}`);
    const r = rng(seed);
    const p = await signIn(app, LICENSED);
    const buy = async (packId: string) =>
      expect((await p.post("/demo/purchase", { packId, idempotencyKey: `buy-${Math.floor(r() * 1e12)}` })).status).toBe(200);
    const playSome = async (each: number) => {
      const plan = Object.keys(GAMES).flatMap((g) => Array<string>(each).fill(g)).sort(() => r() - 0.5);
      const out: Played[] = [];
      for (const g of plan) out.push(await GAMES[g](p, r));
      return out;
    };

    await buy("coins-5000");
    await buy("coins-2500");
    const first = await playSome(4);
    const a = await recordOf(await cashOut(p, 100));

    await buy("coins-1000");
    const second = await playSome(3);
    const b = await recordOf(await cashOut(p, 250));

    expectRounds(a.record, first);
    expectRounds(b.record, second);
    expect(a.record.purchases).toEqual({ count: 2, coins: 7500 });
    expect(b.record.purchases).toEqual({ count: 1, coins: 1000 });
    expect([a.record.coins, b.record.coins]).toEqual([100, 250]);
    expect(a.record.version).toBe(1);

    // Hash chain, and periods that meet exactly.
    const user = await prisma.user.findUniqueOrThrow({ where: { id: p.userId } });
    expect(a.record.previousRecordHash).toBeNull();
    expect(b.record.previousRecordHash).toBe(a.recordHash);
    expect(a.record.period.from).toBe(user.createdAt.toISOString());
    expect(b.record.period.from).toBe(a.record.period.to);
    expect(a.record.period.to).toBe(a.record.createdAt);

    for (const { record, recordHash, canonical } of [a, b]) {
      expect(keccak256(toUtf8Bytes(canonical))).toBe(recordHash);
      expect(sortedJson(record)).toBe(canonical);
      // Nothing that identifies the player, and no seed: only its hash.
      expect(canonical).not.toContain(p.userId);
      expect(canonical.toLowerCase()).not.toContain(p.address.slice(2));
      expect(canonical).not.toContain('"serverSeed"');
      for (const x of [...first, ...second]) expect(canonical).not.toContain(x.serverSeed);
    }

    // The two records account for every coin movement in the ledger.
    const ledger = await prisma.transaction.groupBy({ by: ["type"], where: { userId: p.userId }, _sum: { coinDelta: true }, _count: true });
    const of = (type: string) => ledger.find((l) => l.type === type)?._sum.coinDelta ?? 0;
    expect(-of("GAME_LOSS")).toBe(a.record.totals.staked + b.record.totals.staked);
    expect(of("GAME_WIN")).toBe(a.record.totals.won + b.record.totals.won);
    expect(of("SIMULATED_PURCHASE")).toBe(8500);
    expect(of("CASHOUT_MINT")).toBe(-350);
    expect(user.coinBalance).toBe(8500 + a.record.totals.net + b.record.totals.net - 350);
    expect(await prisma.settledRound.count({ where: { userId: p.userId, voucherId: null } })).toBe(0);
  }, 60_000);

  it("rounds settling while cash-outs run land in exactly one record", async () => {
    const p = await signIn(app, { coinBalance: 50_000, ...LICENSED });
    const r = rng(7);
    const lanes = ["roulette", "keno", "blackjack", "jacks-or-better", "slots"].map(async (g) => {
      const out: Played[] = [];
      for (let i = 0; i < 6; i++) out.push(await GAMES[g](p, r));
      return out;
    });
    const cashouts = (async () => {
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) {
        await new Promise((res) => setTimeout(res, 60));
        ids.push(await cashOut(p, 100));
      }
      return ids;
    })();
    const played = (await Promise.all(lanes)).flat();
    const ids = [...(await cashouts), await cashOut(p, 100)];

    const records = (await Promise.all(ids.map(recordOf))).map((x) => ({ ...x.record, hash: x.recordHash }));
    records.forEach((rec, i) => {
      expect(rec.previousRecordHash).toBe(i ? records[i - 1].hash : null);
      if (i) expect(rec.period.from).toBe(records[i - 1].period.to);
      expectRounds(rec, played.filter((x) => rec.rounds.some((y) => y.id === x.sessionId)));
    });
    expect(records.flatMap((x) => x.rounds.map((y) => y.id)).sort()).toEqual(played.map((x) => x.sessionId).sort());
  }, 60_000);

  it("a hand in progress at cash-out is left for the next record, with its full stake", async () => {
    const p = await signIn(app, { coinBalance: 1_000, ...LICENSED });
    const s = (await p.post("/game/start-session", { betAmount: 5 })).body;
    await p.post("/game/deal", { sessionId: s.sessionId });
    const a = await recordOf(await cashOut(p, 100));
    expect(a.record.rounds).toEqual([]);
    expect(a.record.totals).toEqual({ rounds: 0, staked: 0, won: 0, net: 0 });
    expect(a.canonical).not.toContain(s.sessionId);

    const d = (await p.post("/game/draw", { sessionId: s.sessionId, holds: [true, true, true, true, true] })).body;
    const b = await recordOf(await cashOut(p, 100));
    expectRounds(b.record, [{ ...s, stake: 5, payout: d.payout }]);
  });

  it("a session with an unfinished hand cannot be closed by its own cash-out", async () => {
    const p = await signIn(app, { coinBalance: 1_000, ...LICENSED });
    const s = (await p.post("/game/start-session", { betAmount: 5 })).body;
    await p.post("/game/deal", { sessionId: s.sessionId });
    // Put the session back to ACTIVE, the state blackjack hands are played in.
    await prisma.gameSession.update({ where: { id: s.sessionId }, data: { state: "ACTIVE" } });
    const res = await p.post("/game/cashout", { sessionId: s.sessionId, coinsToCashout: 100 });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("ROUND_IN_PROGRESS");
    expect(await prisma.nFTVoucher.count({ where: { userId: p.userId } })).toBe(0);
  });

  it("refuses the cash-out, and moves no coins, when a round disagrees with the ledger", async () => {
    const p = await signIn(app, { coinBalance: 1_000, ...LICENSED });
    const round = await GAMES.roulette(p, rng(3));
    await prisma.settledRound.update({ where: { sessionId: round.sessionId }, data: { stake: { increment: 1 } } });
    const before = await prisma.user.findUniqueOrThrow({ where: { id: p.userId } });
    const alert = jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await p.post("/wallet/cashout", { coinsToCashout: 100 });
    alert.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.code).toBe("RECORD_MISMATCH");
    const after = await prisma.user.findUniqueOrThrow({ where: { id: p.userId } });
    expect([after.coinBalance, after.lastRecordAt]).toEqual([before.coinBalance, null]);
    expect(await prisma.nFTVoucher.count({ where: { userId: p.userId } })).toBe(0);
  });

  it("stored records cannot be changed or deleted, and time never runs backwards into a closed period", async () => {
    const p = await signIn(app, { coinBalance: 1_000, ...LICENSED });
    const voucherId = await cashOut(p, 100);
    await expect(prisma.voucherRecord.update({ where: { voucherId }, data: { canonical: "{}" } })).rejects.toThrow(/write-once/);
    await expect(prisma.voucherRecord.delete({ where: { voucherId } })).rejects.toThrow(/write-once/);

    // As if the clock had been an hour ahead at the last cash-out.
    const ahead = new Date(Date.now() + 3_600_000);
    await prisma.user.update({ where: { id: p.userId }, data: { lastRecordAt: ahead } });
    await GAMES.keno(p, rng(5));
    const { record } = await recordOf(await cashOut(p, 100));
    expect(record.period.from).toBe(ahead.toISOString());
    expect(record.rounds[0].settledAt >= record.period.from).toBe(true);
    expect(record.period.to > record.rounds[0].settledAt).toBe(true);
  });

  it("canonicalJson refuses anything but integers, strings, booleans, null, arrays and plain objects", () => {
    expect(canonicalJson({ b: [1, null, true], a: 'q"é' })).toBe('{"a":"q\\"é","b":[1,null,true]}');
    for (const bad of [1.5, NaN, 2 ** 53, undefined, 1n, new Date(), { a: undefined }]) expect(() => canonicalJson(bad)).toThrow(/canonicalJson/);
  });
});
