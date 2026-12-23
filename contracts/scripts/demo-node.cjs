// The local demo chain. Same in-memory network as `hardhat node`, with one difference that matters:
// it refuses requests made by web pages.
//
// `hardhat node` answers every origin, over HTTP and WebSocket, and it signs for its unlocked accounts. While
// it runs, any site open in the same browser could mint vouchers or rewrite balances. Here:
//   * a request with an Origin header is refused (browsers always send one on cross-site POSTs),
//   * the Host must be a loopback address on our port (stops DNS rebinding),
//   * only POST with a JSON body is accepted, no CORS headers are sent, and there is no WebSocket endpoint.
// The API reaches it from Node, which sends no Origin. Browsers and phones go through the API's /rpc allowlist.
//
//   node -r hardhat/register scripts/demo-node.cjs [--port 8545]
const http = require("node:http");
const hre = require("hardhat");
const { JsonRpcHandler } = require("hardhat/internal/hardhat-network/jsonrpc/handler");

const i = process.argv.indexOf("--port");
const port = i > 0 ? Number(process.argv[i + 1]) : 8545;

function refusal(req) {
  if (req.headers.origin !== undefined) return "requests from web pages are not accepted";
  if (!new Set([`127.0.0.1:${port}`, `localhost:${port}`]).has(req.headers.host)) return "unexpected Host";
  if (req.method !== "POST") return "use POST";
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return "send application/json";
  return null;
}

async function main() {
  const provider = hre.network.provider;
  const chainId = Number(await provider.request({ method: "eth_chainId" }));
  if (hre.network.name !== "hardhat" || chainId !== 31337) throw new Error(`Expected the in-memory network on chain 31337, got ${hre.network.name} (${chainId})`);
  const handler = new JsonRpcHandler(provider);
  const server = http.createServer((req, res) => {
    const why = refusal(req);
    if (why) {
      res.writeHead(403, { "Content-Type": "text/plain" }).end(`Refused: ${why}\n`);
      return;
    }
    const setHeader = res.setHeader.bind(res);
    res.setHeader = (name, value) => (/^access-control-/i.test(name) ? res : setHeader(name, value));
    void handler.handleHttp(req, res);
  });
  server.on("error", (e) => { console.error(e.message); process.exit(1); });
  server.listen(port, "127.0.0.1", () => console.log(`Demo chain ready on http://127.0.0.1:${port} (chain 31337, in memory)`));
}

main().catch((e) => { console.error(e); process.exit(1); });
