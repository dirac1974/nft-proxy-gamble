import request from "supertest";
import { createApp } from "../../src/app";
import { LICENSED, prisma, setupTestDb, signIn, teardownTestDb } from "./setup";

const app = createApp();
beforeAll(() => setupTestDb());
afterAll(() => teardownTestDb());

const state = async (userId: string) => ({
  coins: (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).coinBalance,
  rows: await prisma.simulatedPurchase.count({ where: { userId } }),
  ledger: await prisma.transaction.findMany({ where: { userId } }),
});

describe("POST /demo/purchase", () => {
  it.each([500, 1000, 2500, 5000])("the %i pack credits exactly its price, with a ledger row and a queued commit", async (coins) => {
    const p = await signIn(app, LICENSED);
    const res = await p.post("/demo/purchase", { packId: `coins-${coins}`, idempotencyKey: "pack-key-1" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ coinsGranted: coins, simulated: true, coinBalance: coins });
    expect(res.body).toMatchObject({ balanceSig: expect.any(String), sigTimestamp: expect.anything(), sigAlg: "ed25519" });

    const { rows, ledger } = await state(p.userId);
    expect(rows).toBe(1);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ type: "SIMULATED_PURCHASE", coinDelta: coins, balanceAfter: coins });
    const row = await prisma.simulatedPurchase.findUniqueOrThrow({ where: { id: ledger[0].purchaseId! } });
    expect(row).toMatchObject({ commitStatus: "PENDING", coinsGranted: coins });
    expect(row.receiptHash).toMatch(/^0x[0-9a-f]{64}$/);

    // At par: cashing everything out returns the price, never more.
    const pack = (await request(app).get("/demo/config")).body.packs.find((x: { id: string }) => x.id === `coins-${coins}`);
    expect(Number(pack.demoPrice) * 100).toBe(coins);
  });

  it("replays the same key without crediting again, and refuses it for another pack", async () => {
    const p = await signIn(app, LICENSED);
    const body = { packId: "coins-500", idempotencyKey: "same-key-123" };
    await p.post("/demo/purchase", body);
    const again = await p.post("/demo/purchase", body);
    expect(again.body).toMatchObject({ coinsGranted: 500, coinBalance: 500, replayed: true });
    const other = await p.post("/demo/purchase", { ...body, packId: "coins-5000" });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(await state(p.userId)).toMatchObject({ coins: 500, rows: 1 });

    // Keys belong to a player: someone else may use the same one.
    const q = await signIn(app, LICENSED);
    expect((await q.post("/demo/purchase", body)).body).toMatchObject({ coinBalance: 500, replayed: false });
  });

  it("ten parallel requests with one key credit once", async () => {
    const p = await signIn(app, LICENSED);
    const all = await Promise.all(Array.from({ length: 10 }, () => p.post("/demo/purchase", { packId: "coins-1000", idempotencyKey: "race-key-1" })));
    expect(all.map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(all.filter((r) => !r.body.replayed)).toHaveLength(1);
    const s = await state(p.userId);
    expect([s.coins, s.rows, s.ledger.length]).toEqual([1000, 1, 1]);
  });

  it("rejects unknown packs, bad keys, client-chosen amounts and missing login", async () => {
    const p = await signIn(app, LICENSED);
    expect((await p.post("/demo/purchase", { packId: "coins-999999", idempotencyKey: "valid-key-1" })).body.code).toBe("UNKNOWN_PACK");
    expect((await p.post("/demo/purchase", { packId: "coins-500", idempotencyKey: "short" })).status).toBe(400);
    expect((await p.post("/demo/purchase", { packId: "coins-500" })).status).toBe(400);
    expect((await p.post("/demo/purchase", { packId: "coins-500", idempotencyKey: "valid-key-2", coins: 1e9 })).body.coinsGranted).toBe(500);
    expect((await request(app).post("/demo/purchase").send({ packId: "coins-500", idempotencyKey: "valid-key-3" })).status).toBe(401);
    expect((await p.post("/iap/verify-purchase", { platform: "google", purchaseToken: "t", productId: "nfpg.coins.100" })).status).toBe(404);
  });
});

describe("GET /demo/config", () => {
  it("is public and has the agreed shape", async () => {
    const res = await request(app).get("/demo/config");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      demo: true,
      notice: "Demo. No real money. A live version would need a gambling licence.",
      chainId: 31337,
      voucherAddress: null, // no contract configured in tests
      creditAddress: null,
      rpcPath: "/rpc",
      balancePublicKey: expect.stringMatching(/^[0-9a-f]{64}$/),
      coinsPerCredit: 100,
      packs: [
        { id: "coins-500", coins: 500, demoPrice: "5.00" },
        { id: "coins-1000", coins: 1000, demoPrice: "10.00" },
        { id: "coins-2500", coins: 2500, demoPrice: "25.00" },
        { id: "coins-5000", coins: 5000, demoPrice: "50.00" },
      ],
      regions: [
        { code: "DEMO-A", name: "Demo Region A (licensed)", licensed: true },
        { code: "DEMO-B", name: "Demo Region B (licensed)", licensed: true },
        { code: "DEMO-X", name: "Demo Region X (not licensed)", licensed: false },
      ],
    });
  });
});
