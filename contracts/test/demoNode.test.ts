import { expect } from "chai";
import { ChildProcess, spawn } from "child_process";
import * as http from "http";
import * as path from "path";

// The demo chain must serve the API but not web pages.
describe("demo-node: request guard", function () {
  this.timeout(60_000);
  const port = 18_600 + (process.pid % 1000);
  let child: ChildProcess;

  before(async () => {
    child = spawn(process.execPath, ["-r", "hardhat/register", "scripts/demo-node.cjs", "--port", String(port)], { cwd: path.join(__dirname, ".."), env: { ...process.env, HARDHAT_NETWORK: "hardhat" } });
    await new Promise<void>((resolve, reject) => {
      let out = "";
      const seen = (b: Buffer) => { out += b; if (out.includes("Demo chain ready")) resolve(); };
      child.stdout!.on("data", seen);
      child.stderr!.on("data", seen);
      child.on("exit", (c) => reject(new Error(`exited ${c}: ${out}`)));
    });
  });
  after(() => { child.removeAllListeners("exit"); child.kill(); });

  const send = (headers: Record<string, string> = {}, method = "POST", rpc = "eth_accounts") =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, method, headers: { "content-type": "application/json", ...headers } }, (res) => {
        let body = "";
        res.on("data", (d) => (body += d)).on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body }));
      });
      req.on("error", reject);
      req.end(method === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: rpc, params: [] }) : undefined);
    });

  it("answers a plain server-side request, without CORS headers", async () => {
    const r = await send({}, "POST", "eth_chainId");
    expect(r.status).to.equal(200);
    expect(JSON.parse(r.body).result).to.equal("0x7a69");
    expect(Object.keys(r.headers).filter((h) => h.startsWith("access-control"))).to.deep.equal([]);
  });

  const refused: [string, Record<string, string>, string?][] = [
    ["a cross-site simple request", { origin: "https://some-site.example", "content-type": "text/plain" }],
    ["a cross-site JSON request", { origin: "https://some-site.example" }],
    ["the demo's own web origin", { origin: "http://localhost:3000" }],
    ["an opaque origin", { origin: "null" }],
    ["a rebound host name", { host: `rebound.example:${port}` }],
    ["a non-JSON body", { "content-type": "text/plain" }],
    ["a CORS preflight", { origin: "https://some-site.example" }, "OPTIONS"],
    ["a WebSocket upgrade", { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "AAAAAAAAAAAAAAAAAAAAAA==" }, "GET"],
  ];
  for (const [name, headers, method] of refused) {
    it(`refuses ${name}`, async () => {
      const r = await send(headers, method);
      expect(r.status).to.equal(403);
      expect(r.headers["access-control-allow-origin"]).to.equal(undefined);
      expect(r.body).to.not.include("0x");
    });
  }
});
