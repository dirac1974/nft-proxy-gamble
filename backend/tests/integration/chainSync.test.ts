import request from "supertest";
import { createApp } from "../../src/app";
import { drainBackground } from "../../src/services/background";
import { chainHealth, resetChainSyncForTest, syncChain } from "../../src/services/chainSync";
import { runChainWorkerTick } from "../../src/services/chainWorker";
import { setMinterChainForTest } from "../../src/services/mintOrchestrator";
import { FakeChain } from "../helpers/fakeChain";
import { LICENSED, prisma, setupTestDb, signIn, teardownTestDb, type TestPlayer } from "./setup";

const app = createApp();
let chain: FakeChain;
let quiet: jest.SpyInstance;

beforeAll(() => setupTestDb());
beforeEach(async () => {
  // A clean database per test: these tests are about which chain rows belong to.
  await drainBackground();
  await setupTestDb();
  resetChainSyncForTest();
  chain = new FakeChain();
  setMinterChainForTest(chain);
  quiet = jest.spyOn(console, "error").mockImplementation(() => {}); // alerts are expected here
});
afterEach(async () => {
  await drainBackground();
  quiet.mockRestore();
});
afterAll(async () => {
  setMinterChainForTest(undefined);
  await teardownTestDb();
});

const player = () => signIn(app, { coinBalance: 10_000, ...LICENSED });
async function mintOne(p: TestPlayer, coins = 500): Promise<{ id: string; tokenId: string }> {
  const res = await p.post("/wallet/cashout", { coinsToCashout: coins });
  expect(res.status).toBe(202);
  await drainBackground();
  await runChainWorkerTick();
  await syncChain(chain);
  const v = await prisma.nFTVoucher.findUniqueOrThrow({ where: { id: res.body.voucherId } });
  expect(v.mintStatus).toBe("MINTED");
  return { id: v.id, tokenId: v.tokenId! };
}
async function nft(p: TestPlayer, id: string): Promise<any> {
  await syncChain(chain);
  return ((await p.get("/nfts")).body as { id: string }[]).find((v) => v.id === id);
}

describe("voucher status from chain events", () => {
  it("mints with the record hash and serves the record by token id", async () => {
    const p = await player();
    const v = await mintOne(p);
    const row = await nft(p, v.id);
    expect(row).toMatchObject({ status: "live", statusError: null, owner: p.address, received: false, mintStatus: "MINTED", coinBalance: 500 });
    expect(chain.minted[0].recordHash).toBe(row.recordHash);
    const rec = await request(app).get(`/vouchers/${v.tokenId}/record`);
    expect(rec.status).toBe(200);
    expect(rec.body.recordHash).toBe(row.recordHash);
    expect(rec.body.record).toMatchObject({ voucherId: v.id, coins: 500 });
    expect((await request(app).get("/vouchers/999/record")).status).toBe(404);
    expect((await request(app).get("/vouchers/-1/record")).status).toBe(400);
    expect((await request(app).get(`/vouchers/0x${"0".repeat(64)}/record`)).status).toBe(404);
  });

  it("follows transfers and redemption for both wallets, and replaying events changes nothing", async () => {
    const [a, b, c] = [await player(), await player(), await player()];
    const v = await mintOne(a);
    chain.transfer(v.tokenId, a.address, b.address);
    expect(await nft(a, v.id)).toMatchObject({ status: "transferred", owner: b.address });
    expect(await nft(b, v.id)).toMatchObject({ status: "live", received: true });
    expect(await nft(c, v.id)).toBeUndefined();
    expect((await c.get(`/nfts/${v.id}`)).status).toBe(404);

    chain.transfer(v.tokenId, b.address, a.address);
    chain.transfer(v.tokenId, a.address, b.address);
    chain.redeem(v.tokenId, b.address);
    expect(await nft(a, v.id)).toMatchObject({ status: "redeemed", owner: b.address });
    const before = await prisma.nFTVoucher.findUniqueOrThrow({ where: { id: v.id } });
    expect(before.redeemedAt).not.toBeNull();

    // Replay everything, as after a crash between applying events and saving the cursor.
    await prisma.chainDeployment.updateMany({ data: { lastBlock: -1, lastBlockHash: null } });
    await syncChain(chain);
    const { updatedAt: _1, ...x } = before;
    const { updatedAt: _2, ...y } = await prisma.nFTVoucher.findUniqueOrThrow({ where: { id: v.id } });
    expect(y).toEqual(x);
  });

  it("reports frozen, unfrozen and voided", async () => {
    const p = await player();
    const v = await mintOne(p);
    for (const [code, status] of [[4, "frozen"], [1, "live"], [3, "voided"]] as const) {
      chain.setStatus(v.tokenId, code);
      expect((await nft(p, v.id)).status).toBe(status);
    }
  });

  it("learns the token id from the mint event even if the worker never saw the receipt", async () => {
    const p = await player();
    const v = await mintOne(p);
    await prisma.nFTVoucher.update({ where: { id: v.id }, data: { mintStatus: "MINTING", tokenId: null, deploymentId: null, eventBlock: -1, eventLogIndex: -1 } });
    await prisma.chainDeployment.updateMany({ data: { lastBlock: -1, lastBlockHash: null } });
    chain.redeem(v.tokenId, p.address);
    expect(await nft(p, v.id)).toMatchObject({ mintStatus: "MINTED", tokenId: v.tokenId, status: "redeemed" });
    expect(chain.minted).toHaveLength(1);
  });
});

describe("a chain that is down, wrong or reset", () => {
  it("restart: old vouchers say chain_reset, a reused token id is never confused with them", async () => {
    const p = await player();
    const old = await mintOne(p, 500);
    chain.restart();
    expect(await nft(p, old.id)).toMatchObject({ status: "chain_reset", statusError: { code: "CHAIN_RESET" } });
    expect(chainHealth()).toMatchObject({ ok: true, resetDetectedAt: expect.any(String) });
    const gone = await request(app).get(`/vouchers/${old.tokenId}/record`);
    expect(gone.status).toBe(410);
    expect(gone.body.code).toBe("CHAIN_RESET");

    const fresh = await mintOne(p, 700);
    expect(fresh.tokenId).toBe(old.tokenId);
    chain.redeem(fresh.tokenId, p.address);
    expect((await nft(p, fresh.id)).status).toBe("redeemed");
    expect((await nft(p, old.id)).status).toBe("chain_reset");
    expect((await request(app).get(`/vouchers/${fresh.tokenId}/record`)).body.record.coins).toBe(700);
  });

  it("restart: cash-outs and purchase entries in flight are sent again on the new chain, once", async () => {
    const p = await player();
    await syncChain(chain);
    chain.automine = false;
    await p.post("/demo/purchase", { packId: "coins-500", idempotencyKey: "in-flight-1" });
    const { voucherId } = (await p.post("/wallet/cashout", { coinsToCashout: 300 })).body;
    await drainBackground();
    expect((await prisma.nFTVoucher.findUniqueOrThrow({ where: { id: voucherId } })).mintStatus).toBe("MINTING");

    chain.restart();
    chain.automine = true;
    await runChainWorkerTick();
    await runChainWorkerTick();
    expect((await nft(p, voucherId)).status).toBe("live");
    expect(chain.minted).toHaveLength(1);
    expect(chain.commits).toHaveLength(1);
  });

  it("rewound history on the same chain is noticed and replayed", async () => {
    const p = await player();
    const kept = await mintOne(p, 200);
    const head = await chain.blockNumber();
    const lost = await mintOne(p, 300);
    chain.rewind(head);
    chain.statuses.delete(lost.tokenId);
    expect((await nft(p, lost.id)).status).toBe("chain_reset");
    expect((await nft(p, kept.id)).status).toBe("live");
  });

  it.each([
    ["CHAIN_UNREACHABLE", (c: FakeChain) => (c.offline = true)],
    ["WRONG_CHAIN", (c: FakeChain) => (c.chainId = 137)],
    ["CONTRACT_NOT_FOUND", (c: FakeChain) => (c.hasContract = false)],
  ])("%s: says so, and sends nothing", async (code, breakIt) => {
    const p = await player();
    const v = await mintOne(p);
    breakIt(chain);
    expect(await nft(p, v.id)).toMatchObject({ status: "live", statusError: { code, message: expect.any(String) } });
    expect((await request(app).get("/health")).body.chain).toMatchObject({ ok: false, code });
    const sent = chain.broadcasts.length;
    const { voucherId } = (await p.post("/wallet/cashout", { coinsToCashout: 100 })).body;
    await drainBackground();
    await runChainWorkerTick();
    expect(chain.broadcasts).toHaveLength(sent);
    expect((await nft(p, voucherId)).status).toBe("pending");
  });
});
