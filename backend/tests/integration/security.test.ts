import request from "supertest";
import { Wallet } from "ethers";
import { createApp } from "../../src/app.js";
import { LICENSED, prisma, setupTestDb, teardownTestDb } from "./setup.js";
import { verifyBalanceSig } from "../../src/services/balanceSigning.js";

const app = createApp();
const testWallet = Wallet.createRandom();
let authToken: string;
let userId: string;

beforeAll(async () => {
  await setupTestDb();
  const nonceRes = await request(app).get(`/auth/nonce?address=${testWallet.address}`);
  const signature = await testWallet.signMessage((nonceRes.body as { nonce: string }).nonce);
  const authRes = await request(app)
    .post("/auth/verify")
    .send({ address: testWallet.address, signature });
  authToken = (authRes.body as { token: string }).token;
  userId = (authRes.body as { userId: string }).userId;
  // Play and cash-out need the simulated licence checks (services/compliance.ts).
  await prisma.user.update({ where: { id: userId }, data: { coinBalance: 10_000, ...LICENSED } });
});

afterAll(() => teardownTestDb());

describe("GET /balance — signed response", () => {
  it("includes balanceSig and sigTimestamp", async () => {
    const res = await request(app)
      .get("/balance")
      .set("Authorization", `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expect(res.body.coinBalance).toBeGreaterThanOrEqual(0);
    expect(res.body.balanceSig).toMatch(/^[0-9a-f]{128}$/);
    expect(res.body.sigAlg).toBe("ed25519");
    expect(res.body.sigTimestamp).toBeGreaterThan(0);
  });

  it("balanceSig is valid for the returned balance", async () => {
    const res = await request(app)
      .get("/balance")
      .set("Authorization", `Bearer ${authToken}`);
    const { coinBalance, balanceSig, sigTimestamp } = res.body as {
      coinBalance: number;
      balanceSig: string;
      sigTimestamp: number;
    };
    expect(verifyBalanceSig(userId, coinBalance, sigTimestamp, balanceSig)).toBe(true);
  });

  it("returns 401 without auth token", async () => {
    const res = await request(app).get("/balance");
    expect(res.status).toBe(401);
  });
});

describe("POST /game/draw — signed response", () => {
  let sessionId: string;

  beforeEach(async () => {
    await prisma.user.update({ where: { id: userId }, data: { coinBalance: 500 } });
    const startRes = await request(app)
      .post("/game/start-session")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ betAmount: 1 });
    sessionId = (startRes.body as { sessionId: string }).sessionId;
    await request(app)
      .post("/game/deal")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ sessionId });
  });

  it("draw response includes balanceSig and sigTimestamp", async () => {
    const res = await request(app)
      .post("/game/draw")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ sessionId, holds: [false, false, false, false, false] });
    expect(res.status).toBe(200);
    expect(res.body.balanceSig).toMatch(/^[0-9a-f]{128}$/);
    expect(res.body.sigTimestamp).toBeGreaterThan(0);
  });

  it("draw balanceSig is valid for newBalance", async () => {
    const res = await request(app)
      .post("/game/draw")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ sessionId, holds: [false, false, false, false, false] });
    const { coinBalance, balanceSig, sigTimestamp } = res.body as {
      coinBalance: number;
      balanceSig: string;
      sigTimestamp: number;
    };
    expect(verifyBalanceSig(userId, coinBalance, sigTimestamp, balanceSig)).toBe(true);
  });

  it("draw reveals serverSeed for fairness verification", async () => {
    const res = await request(app)
      .post("/game/draw")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ sessionId, holds: [false, false, false, false, false] });
    expect(res.body.serverSeed).toBeTruthy();
  });
});

describe("POST /game/cashout — rate limiting", () => {
  it("returns 429 after 5 cashouts in the same calendar day", async () => {
    // Create 5 cashouts directly in DB to hit the rate limit
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const now = new Date();

    await prisma.transaction.createMany({
      data: Array.from({ length: 5 }).map((_, i) => ({
        userId,
        type: "CASHOUT_MINT" as const,
        coinDelta: -100,
        balanceAfter: 9000 - i * 100,
        createdAt: new Date(today.getTime() + i * 1000),
      })),
    });

    // Set up a new session to try to cashout
    await prisma.user.update({ where: { id: userId }, data: { coinBalance: 500 } });
    const startRes = await request(app)
      .post("/game/start-session")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ betAmount: 1 });
    const sid = (startRes.body as { sessionId: string }).sessionId;

    const res = await request(app)
      .post("/game/cashout")
      .set("Authorization", `Bearer ${authToken}`)
      .send({ sessionId: sid, coinsToCashout: 100 });

    expect(res.status).toBe(429);
    expect(res.body.error).toMatch(/daily cashout limit/i);

    // Cleanup
    await prisma.transaction.deleteMany({
      where: { userId, type: "CASHOUT_MINT", createdAt: { gte: today } },
    });
  });
});

describe("purchase replay prevention", () => {
  it("one idempotency key credits once, however often it is sent", async () => {
    await prisma.user.update({ where: { id: userId }, data: { coinBalance: 0 } });
    const buy = () =>
      request(app).post("/demo/purchase").set("Authorization", `Bearer ${authToken}`).send({ packId: "coins-500", idempotencyKey: "replay-key-1" });
    const results = await Promise.all([buy(), buy(), buy()]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.coinBalance).toBe(500);
    expect(await prisma.simulatedPurchase.count({ where: { userId } })).toBe(1);
  });
});

describe("Auth security", () => {
  it("returns 401 for invalid JWT", async () => {
    const res = await request(app)
      .get("/balance")
      .set("Authorization", "Bearer invalid.jwt.token");
    expect(res.status).toBe(401);
  });

  it("returns 401 for missing auth header", async () => {
    const res = await request(app).post("/game/start-session").send({ betAmount: 1 });
    expect(res.status).toBe(401);
  });
});
