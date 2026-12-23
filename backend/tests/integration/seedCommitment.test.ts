import request from "supertest";
import { createApp } from "../../src/app";
import { hashServerSeed } from "../../src/services/videoPoker";
import { GAMES, rng } from "../helpers/play";
import { LICENSED, prisma, setupTestDb, signIn, teardownTestDb, type TestPlayer } from "./setup";

const app = createApp();
beforeAll(() => setupTestDb());
afterAll(() => teardownTestDb());

const STARTS: [string, object][] = [
  ["/game/start-session", { betAmount: 1 }],
  ["/game/start-session", { betAmount: 1, variant: "bonus-poker" }],
  ["/game/start-session", { betAmount: 1, variant: "deuces-wild" }],
  ["/blackjack/start-session", {}],
  ["/roulette/start-session", {}],
  ["/keno/start-session", { mode: "single" }],
  ["/keno/start-session", { mode: "quad" }],
  ["/slots/start-session", {}],
];
const player = () => signIn(app, { coinBalance: 100_000, ...LICENSED });
const commitment = async (p: TestPlayer) => (await p.get("/fairness/commitment")).body.nextServerSeedHash as string;

describe("server-seed commitments across games", () => {
  it("one chain runs through every game; each start uses the hash published before it", async () => {
    const p = await player();
    let held = await commitment(p);
    expect(held).toMatch(/^0x[0-9a-f]{64}$/);
    for (const [path, body] of [...STARTS, ...STARTS]) {
      const res = await p.post(path, { ...body, clientSeed: "mine", expectedServerSeedHash: held });
      expect([path, res.status]).toEqual([path, 201]);
      expect(res.body.serverSeedHash).toBe(held);
      expect(res.body.clientSeed).toBe("mine");
      expect(res.body.nextServerSeedHash).not.toBe(held);
      held = res.body.nextServerSeedHash;
      expect(await commitment(p)).toBe(held);
    }
  });

  it("login reports the same commitment under both names, and needs no licence step to read", async () => {
    const { Wallet } = await import("ethers");
    const w = Wallet.createRandom();
    const login = async () => {
      const { nonce } = (await request(app).get(`/auth/nonce?address=${w.address}`)).body;
      return (await request(app).post("/auth/verify").send({ address: w.address, signature: await w.signMessage(nonce) })).body;
    };
    const first = await login();
    expect(first.nextServerSeedHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(first.serverSeedChainHash).toBe(first.nextServerSeedHash);
    const read = () => request(app).get("/fairness/commitment").set("Authorization", `Bearer ${first.token}`);
    expect((await read()).body).toEqual({ nextServerSeedHash: first.nextServerSeedHash });
    expect((await request(app).get("/fairness/commitment")).status).toBe(401);

    // An account without a chain gets one, and it does not change between reads.
    await prisma.user.update({ where: { id: first.userId }, data: { nextServerSeed: null, nextServerSeedHash: null } });
    const [a, b] = await Promise.all([read(), read()]);
    expect(a.body).toEqual(b.body);
    expect((await login()).nextServerSeedHash).toBe(a.body.nextServerSeedHash);
  });

  it.each(STARTS)("%s %j refuses a stale commitment without using a seed or creating a session", async (path, body) => {
    const p = await player();
    const stale = await commitment(p);
    await p.post("/roulette/start-session"); // a second device
    const current = await commitment(p);
    const res = await p.post(path, { ...body, expectedServerSeedHash: stale });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "SEED_COMMITMENT_STALE", nextServerSeedHash: current });
    expect(await commitment(p)).toBe(current);
    expect(await prisma.gameSession.count({ where: { userId: p.userId } })).toBe(1);
    expect((await p.post(path, { ...body, expectedServerSeedHash: current })).body.serverSeedHash).toBe(current);
    expect((await p.post(path, { ...body, expectedServerSeedHash: "nope" })).status).toBe(400);
  });

  it("parallel starts holding one commitment: exactly one gets it", async () => {
    const p = await player();
    const held = await commitment(p);
    const all = await Promise.all(STARTS.map(([path, body]) => p.post(path, { ...body, expectedServerSeedHash: held })));
    const won = all.filter((r) => r.status === 201);
    expect(won).toHaveLength(1);
    expect(won[0].body.serverSeedHash).toBe(held);
    for (const r of all.filter((x) => x !== won[0])) expect([r.status, r.body.code]).toEqual([409, "SEED_COMMITMENT_STALE"]);
  });

  it("parallel starts without it still form one unbroken chain with no seed used twice", async () => {
    const p = await player();
    const first = await commitment(p);
    const all = (await Promise.all([...STARTS, ...STARTS].map(([path, body]) => p.post(path, body)))).map((r) => r.body);
    const next = new Map(all.map((s) => [s.serverSeedHash as string, s.nextServerSeedHash as string]));
    expect(next.size).toBe(all.length);
    let at = first;
    for (let i = 0; i < all.length; i++) at = next.get(at)!;
    expect(at).toBe(await commitment(p));
  });

  it("slot auto-resolve: old features settle with their own seed, and a stale start settles nothing", async () => {
    const p = await player();
    let pending: { sessionId: string; serverSeedHash: string } | undefined;
    for (let i = 0; i < 1_000 && !pending; i++) {
      const s = (await p.post("/slots/start-session")).body;
      if ((await p.post("/slots/spin", { sessionId: s.sessionId, betLevel: 1 })).body.feature.triggered) pending = s;
    }
    const settled = () => prisma.settledRound.count({ where: { sessionId: pending!.sessionId } });
    const stale = await p.post("/slots/start-session", { expectedServerSeedHash: pending!.serverSeedHash });
    expect(stale.body.code).toBe("SEED_COMMITMENT_STALE");
    expect(await settled()).toBe(0);

    const held = await commitment(p);
    const res = (await p.post("/slots/start-session", { expectedServerSeedHash: held })).body;
    expect(res.serverSeedHash).toBe(held);
    expect(res.nextServerSeedHash).toBe(await commitment(p));
    expect(res.autoResolvedFeatures).toHaveLength(1);
    expect(res.autoResolvedFeatures[0].sessionId).toBe(pending!.sessionId);
    expect(hashServerSeed(res.autoResolvedFeatures[0].serverSeed)).toBe(pending!.serverSeedHash);
    expect(await settled()).toBe(1);
  }, 60_000);

  it("every revealed seed hashes to the commitment of its session", async () => {
    const p = await player();
    for (const play of Object.values(GAMES)) {
      const round = await play(p, rng(11));
      expect(hashServerSeed(round.serverSeed)).toBe(round.serverSeedHash);
    }
  });
});

describe("blackjack rules", () => {
  it("start-session states the exact return and the rounding rule", async () => {
    const p = await player();
    expect((await p.post("/blackjack/start-session")).body).toMatchObject({ rtp: 99.38, roundingNote: expect.stringMatching(/rounded down.*even bet/) });
  });
});
