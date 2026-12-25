import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";

const mockConfig = { CHAIN_RPC: "http://127.0.0.1:1", NODE_ENV: "test" };
jest.mock("../../src/config/index.js", () => {
  const actual = jest.requireActual("../../src/config/index.js") as { config: object };
  return { ...actual, config: Object.assign(mockConfig, { ...actual.config, ...mockConfig }) };
});

import { createApp } from "../../src/app";
import { RPC_MAX_BATCH, sanitizeRpcError } from "../../src/routes/rpc";

type Call = { id: number; method: string; params: unknown[] };
let upstream: http.Server;
let seen: { headers: http.IncomingHttpHeaders; url?: string; calls: Call[] }[] = [];
let answer: (c: Call) => object = (c) => ({ result: `ok:${c.method}` });
let quiet: jest.SpyInstance;
const app = createApp();
const rpc = (body: unknown) => request(app).post("/rpc").send(body as object);
const call = (method: string, params: unknown[] = [], id: unknown = 1) => ({ jsonrpc: "2.0", id, method, params });

beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const calls = JSON.parse(raw) as Call[];
      seen.push({ headers: req.headers, url: req.url, calls });
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(calls.map((c) => ({ jsonrpc: "2.0", id: c.id, ...answer(c) })).reverse())); // order must not matter
    });
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  mockConfig.CHAIN_RPC = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
  quiet = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(async () => {
  quiet.mockRestore();
  await new Promise((r) => upstream.close(r));
});
beforeEach(() => {
  seen = [];
  answer = (c) => ({ result: `ok:${c.method}` });
});

describe("POST /rpc", () => {
  it("forwards allowed calls and keeps the caller's ids", async () => {
    expect((await rpc(call("eth_chainId", [], "abc"))).body).toEqual({ jsonrpc: "2.0", id: "abc", result: "ok:eth_chainId" });
    const batch = await rpc([call("eth_call", [], 7), call("eth_blockNumber", [], 7), call("eth_sendRawTransaction", ["0x00"], null)]);
    expect(batch.body.map((r: { id: unknown; result: string }) => [r.id, r.result])).toEqual([
      [7, "ok:eth_call"],
      [7, "ok:eth_blockNumber"],
      [null, "ok:eth_sendRawTransaction"],
    ]);
  });

  it.each([
    "eth_sendTransaction", "eth_accounts", "eth_sign", "eth_signTransaction", "eth_signTypedData_v4", "eth_requestAccounts",
    "eth_newFilter", "eth_subscribe", "hardhat_impersonateAccount", "hardhat_setBalance", "hardhat_reset", "evm_mine", "evm_revert",
    "evm_setNextBlockTimestamp", "debug_traceTransaction", "personal_unlockAccount", "web3_clientVersion", "txpool_content",
    "ETH_CHAINID", " eth_chainId", "eth_chainId ", "eth_chainId\u0000", "__proto__", "constructor", "",
  ])("refuses %j alone and inside a batch, without contacting the chain for it", async (method) => {
    const one = await rpc(call(method));
    expect(one.body.error.code).toBe(-32601);
    expect(seen).toHaveLength(0);
    const batch = (await rpc([call("eth_chainId", [], 1), call(method, [], 2), call("net_version", [], 3)])).body;
    expect(batch.map((r: { error?: { code: number }; result?: string }) => r.error?.code ?? r.result)).toEqual(["ok:eth_chainId", -32601, "ok:net_version"]);
    expect(seen.flatMap((s) => s.calls.map((c) => c.method))).toEqual(["eth_chainId", "net_version"]);
  });

  it("refuses nested batches and malformed requests", async () => {
    const bad = [[call("eth_accounts")], null, 5, "eth_chainId", { method: "eth_chainId" }, { ...call("eth_chainId"), method: ["eth_accounts"] }, { ...call("eth_chainId"), id: {} }];
    const res = await rpc(bad);
    expect(res.body.map((r: { error: { code: number } }) => r.error.code)).toEqual(bad.map(() => -32600));
    expect((await rpc({ ...call("eth_chainId"), params: { a: 1 } })).body.error.code).toBe(-32602);
    expect(seen).toHaveLength(0);
  });

  it("nothing in the request changes the upstream, and only checked fields are sent", async () => {
    await request(app)
      .post("/rpc/?url=http://evil.example")
      .set({ Host: "10.9.8.7:1234", "X-Forwarded-Host": "evil.example", Cookie: "a=b", Authorization: "Bearer secret" })
      .send({ ...call("eth_chainId"), url: "http://evil.example", chainRpc: "http://evil.example" });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("/");
    expect(seen[0].calls).toEqual([{ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }]);
    expect(seen[0].headers.host).toBe(new URL(mockConfig.CHAIN_RPC).host);
    expect(seen[0].headers.authorization ?? seen[0].headers.cookie).toBeUndefined();
  });

  it("caps batch and body size, and answers bad JSON as JSON-RPC", async () => {
    expect((await rpc(Array.from({ length: RPC_MAX_BATCH }, () => call("eth_chainId")))).status).toBe(200);
    expect((await rpc(Array.from({ length: RPC_MAX_BATCH + 1 }, () => call("eth_chainId")))).status).toBe(400);
    expect((await rpc([])).status).toBe(400);
    expect((await rpc(call("eth_sendRawTransaction", ["0x" + "0".repeat(70_000)]))).status).toBe(413);
    const bad = await request(app).post("/rpc").set("Content-Type", "application/json").send("{nope");
    expect([bad.status, bad.body.error.code]).toEqual([400, -32700]);
    expect((await request(app).get("/rpc")).status).toBe(405);
  });

  it("keeps revert reasons and data but no node internals", async () => {
    const data = "0x08c379a0" + "00".repeat(8);
    answer = () => ({ error: { code: -32603, message: "Error: VM Exception while processing transaction: reverted with reason string 'Voucher paused'", data: { message: "x", data } } });
    expect((await rpc(call("eth_call"))).body.error).toEqual({ code: -32603, message: "execution reverted: Voucher paused", data });
    answer = () => ({ error: { code: -32000, message: "Error at C:\\Users\\me\\contracts\\node_modules\\hardhat\\x.js:1", data: { stack: "secret stack" } } });
    expect((await rpc(call("eth_call"))).body.error).toEqual({ code: -32000, message: "The demo chain rejected the request" });
    expect(sanitizeRpcError({ code: -32000, message: "Nonce too low. Expected nonce to be 5 but got 3." }).message).toBe("nonce too low");
    expect(sanitizeRpcError("boom")).toEqual({ code: -32603, message: "The demo chain rejected the request" });
  });

  it("suggests zero fees, so a wallet with no ETH can send with library defaults", async () => {
    answer = (c) => ({ result: c.method === "eth_feeHistory" ? { oldestBlock: "0x1", baseFeePerGas: ["0x7", "0x8"], gasUsedRatio: [0.5], reward: [["0x3b9aca00", "0x1"]] } : "0x3b9aca00" });
    const res = await rpc([call("eth_gasPrice"), call("eth_maxPriorityFeePerGas"), call("eth_feeHistory", ["0x1", "latest", [25, 75]]), call("eth_getBalance")]);
    expect(res.body.map((r: { result: unknown }) => r.result)).toEqual([
      "0x0",
      "0x0",
      { oldestBlock: "0x1", baseFeePerGas: ["0x0", "0x0"], gasUsedRatio: [0.5], reward: [["0x0", "0x0"]] },
      "0x3b9aca00",
    ]);
  });

  it("does not follow a redirect to another host", async () => {
    const saved = mockConfig.CHAIN_RPC;
    const redirecting = http.createServer((_req, res) => res.writeHead(307, { Location: saved }).end());
    await new Promise<void>((r) => redirecting.listen(0, "127.0.0.1", r));
    mockConfig.CHAIN_RPC = `http://127.0.0.1:${(redirecting.address() as AddressInfo).port}`;
    expect((await rpc(call("eth_chainId"))).status).toBe(502);
    expect(seen).toHaveLength(0);
    mockConfig.CHAIN_RPC = saved;
    await new Promise((r) => redirecting.close(r));
  });

  it("an unreachable chain is a 502 that names no address", async () => {
    const saved = mockConfig.CHAIN_RPC;
    mockConfig.CHAIN_RPC = "http://127.0.0.1:1";
    const res = await rpc([call("eth_chainId", [], 1), call("eth_blockNumber", [], 2)]);
    mockConfig.CHAIN_RPC = saved;
    expect(res.status).toBe(502);
    expect(res.body.map((r: { id: number }) => r.id)).toEqual([1, 2]);
    expect(JSON.stringify(res.body)).not.toMatch(/127\.0\.0\.1|ECONN/);
  });
});
