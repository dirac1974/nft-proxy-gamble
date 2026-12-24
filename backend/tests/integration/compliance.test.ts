import request from "supertest";
import { createApp } from "../../src/app";
import { REGIONS } from "../../src/services/compliance";
import { GAMES, rng } from "../helpers/play";
import { LICENSED, prisma, setupTestDb, signIn, teardownTestDb, type TestPlayer } from "./setup";

const app = createApp();
beforeAll(() => setupTestDb());
afterAll(() => teardownTestDb());

const purchase = { packId: "coins-500", idempotencyKey: "gate-test-key" };
// Every request that starts a round, places an opening stake or buys coins.
const PLAY_ROUTES: [string, object][] = [
  ["/demo/purchase", purchase],
  ["/game/start-session", { betAmount: 1 }],
  ["/game/deal", { sessionId: "x" }],
  ["/blackjack/start-session", {}],
  ["/blackjack/deal", { sessionId: "x", bet: 10 }],
  ["/roulette/start-session", {}],
  ["/roulette/spin", { sessionId: "x", bets: [{ type: "red", amount: 1 }] }],
  ["/keno/start-session", { mode: "single" }],
  ["/keno/play", { sessionId: "x", cards: [{ spots: [1], bet: 10 }] }],
  ["/slots/start-session", {}],
  ["/slots/spin", { sessionId: "x", betLevel: 1 }],
];

describe("simulated licence checks", () => {
  it("walks through the steps, labels every answer simulated and audits each step", async () => {
    const p = await signIn(app);
    const start = await p.get("/compliance/status");
    expect(start.body).toMatchObject({ simulated: true, identity: false, age: false, region: null, regionLicensed: false, canPlay: false, canCashOut: false, missing: ["identity", "age", "region"] });

    expect((await p.post("/compliance/simulate", { step: "age" })).body).toMatchObject({ simulated: true, age: true, canPlay: false });
    expect((await p.post("/compliance/simulate", { step: "region", region: "DEMO-A" })).body).toMatchObject({ simulated: true, region: "DEMO-A", regionLicensed: true, canPlay: true, canCashOut: false });
    expect((await p.post("/compliance/simulate", { step: "identity" })).body).toMatchObject({ simulated: true, identity: true, canCashOut: true, missing: [] });
    expect((await p.post("/compliance/simulate", { step: "region", region: "DEMO-X" })).body).toMatchObject({ simulated: true, regionLicensed: false, canPlay: false, canCashOut: false });

    const events = await prisma.complianceEvent.findMany({ where: { userId: p.userId }, orderBy: { createdAt: "asc" } });
    expect(events.map((e) => [e.step, e.region, e.licensed])).toEqual([
      ["age", null, null],
      ["region", "DEMO-A", true],
      ["identity", null, null],
      ["region", "DEMO-X", false],
    ]);
  });

  it("rejects unknown regions and steps, and needs a login", async () => {
    const p = await signIn(app);
    const res = await p.post("/compliance/simulate", { step: "region", region: "US-NV" });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "UNKNOWN_REGION", simulated: true });
    expect((await p.post("/compliance/simulate", { step: "region" })).status).toBe(400);
    expect((await p.post("/compliance/simulate", { step: "admin" })).status).toBe(400);
    expect((await request(app).get("/compliance/status")).status).toBe(401);
    expect((await request(app).post("/compliance/simulate").send({ step: "age" })).status).toBe(401);
    expect(await prisma.complianceEvent.count({ where: { userId: p.userId } })).toBe(0);
  });

  it.each(PLAY_ROUTES)("%s needs age and a licensed region", async (path, body) => {
    const p = await signIn(app, { coinBalance: 1_000 });
    const none = await p.post(path, body);
    expect(none.status).toBe(403);
    expect(none.body).toMatchObject({ code: "COMPLIANCE_REQUIRED", missing: ["age", "region"], simulated: true });

    await prisma.user.update({ where: { id: p.userId }, data: { ageCheckedAt: new Date(), regionCode: "DEMO-X" } });
    const unlicensed = await p.post(path, body);
    expect(unlicensed.status).toBe(451);
    expect(unlicensed.body).toMatchObject({ code: "REGION_NOT_LICENSED", simulated: true });

    // A code that is no longer (or never was) on the list is refused too.
    await prisma.user.update({ where: { id: p.userId }, data: { regionCode: "DEMO-Z" } });
    expect((await p.post(path, body)).status).toBe(451);

    // Licensed: the gate opens (identity is not needed), so the answer is the route's own.
    await prisma.user.update({ where: { id: p.userId }, data: { regionCode: "DEMO-B" } });
    expect([200, 201, 404]).toContain((await p.post(path, body)).status);
    const { coinBalance } = await prisma.user.findUniqueOrThrow({ where: { id: p.userId } });
    expect(coinBalance).toBe(path === "/demo/purchase" ? 1_500 : 1_000);
  });

  it("covers every game", async () => {
    const p = await signIn(app, { coinBalance: 10_000 });
    for (const play of Object.values(GAMES)) await expect(play(p, rng(1))).rejects.toThrow(/COMPLIANCE_REQUIRED/);
    expect(await prisma.gameSession.count({ where: { userId: p.userId } })).toBe(0);
  });

  it("cash-out also needs identity", async () => {
    const p = await signIn(app, { coinBalance: 1_000, ...LICENSED, identityCheckedAt: null });
    const res = await p.post("/wallet/cashout", { coinsToCashout: 100 });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: "COMPLIANCE_REQUIRED", missing: ["identity"] });
    await p.post("/compliance/simulate", { step: "identity" });
    await p.post("/compliance/simulate", { step: "region", region: "DEMO-X" });
    expect((await p.post("/wallet/cashout", { coinsToCashout: 100 })).status).toBe(451);
    await p.post("/compliance/simulate", { step: "region", region: "DEMO-A" });
    expect((await p.post("/wallet/cashout", { coinsToCashout: 100 })).status).toBe(202);
  });

  it("only listed regions with licensed: true pass", () => {
    expect(REGIONS.map((r) => [r.code, r.name, r.licensed])).toEqual([
      ["DEMO-A", "Demo Region A (licensed)", true],
      ["DEMO-B", "Demo Region B (licensed)", true],
      ["DEMO-X", "Demo Region X (not licensed)", false],
    ]);
  });
});

// Every way the player can lose the right to bet while a hand is on the table.
const BLOCKS: [string, (p: TestPlayer) => Promise<unknown>, number, string][] = [
  ["region changed to unlicensed", (p) => p.post("/compliance/simulate", { step: "region", region: "DEMO-X" }), 451, "REGION_NOT_LICENSED"],
  ["self-exclusion", (p) => prisma.user.update({ where: { id: p.userId }, data: { selfExcludedUntil: new Date(Date.now() + 1e9) } }), 403, "RG_SELF_EXCLUDED"],
];

describe.each(BLOCKS)("mid-hand: %s", (_name, block, status, code) => {
  /** Deal until the open hand offers `action` (or insurance), keeping it unfinished. */
  async function openHand(p: TestPlayer, wanted: string): Promise<string> {
    for (let i = 0; i < 400; i++) {
      const { sessionId } = (await p.post("/blackjack/start-session")).body;
      const st = (await p.post("/blackjack/deal", { sessionId, bet: 10 })).body;
      if (st.phase === wanted || (st.phase !== "settled" && st.phase !== "insurance" && (st.legalActions as string[]).includes(wanted))) return sessionId;
    }
    throw new Error(`no hand offered ${wanted}`);
  }

  it.each(["double", "split"])("refuses %s but lets the hand be finished", async (action) => {
    const p = await signIn(app, { coinBalance: 100_000, ...LICENSED });
    const sessionId = await openHand(p, action);
    const { coinBalance } = await prisma.user.findUniqueOrThrow({ where: { id: p.userId } });
    await block(p);
    const refused = await p.post("/blackjack/action", { sessionId, action });
    expect(refused.status).toBe(status);
    expect(refused.body.code).toBe(code);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: p.userId } })).coinBalance).toBe(coinBalance);
    const done = await p.post("/blackjack/action", { sessionId, action: "stand" });
    expect(done.status).toBe(200);
    expect(done.body.phase).toBe("settled");
  }, 30_000);

  it("refuses insurance but lets it be declined", async () => {
    const p = await signIn(app, { coinBalance: 100_000, ...LICENSED });
    const sessionId = await openHand(p, "insurance");
    await block(p);
    expect((await p.post("/blackjack/insurance", { sessionId, take: true })).status).toBe(status);
    expect((await p.post("/blackjack/insurance", { sessionId, take: false })).status).toBe(200);
  }, 30_000);

  it("lets a dealt video poker hand be drawn", async () => {
    const p = await signIn(app, { coinBalance: 1_000, ...LICENSED });
    const { sessionId } = (await p.post("/game/start-session", { betAmount: 1 })).body;
    await p.post("/game/deal", { sessionId });
    await block(p);
    expect((await p.post("/game/draw", { sessionId, holds: [false, false, false, false, false] })).status).toBe(200);
    expect((await p.post("/game/start-session", { betAmount: 1 })).status).toBe(status);
  });

  it("lets a triggered slot feature be played", async () => {
    const p = await signIn(app, { coinBalance: 1_000_000, ...LICENSED });
    for (let i = 0; ; i++) {
      if (i === 2500) throw new Error("no feature in 2500 spins"); // about 1 spin in 139 has one
      const { sessionId } = (await p.post("/slots/start-session")).body;
      const spin = (await p.post("/slots/spin", { sessionId, betLevel: 1 })).body;
      if (!spin.feature.triggered) continue;
      await block(p);
      expect((await p.post("/slots/feature", { sessionId, option: "jade" })).status).toBe(200);
      return;
    }
  }, 120_000);
});
