// End-to-end check against a real local Hardhat chain and the real contracts:
//
//   cd contracts && npx hardhat compile
//   cd backend   && npm run check:chain
//
// Starts its own node, deployment, database and API server on spare ports and
// stops them again, so it can run next to a demo that is already up. Needs
// Postgres (default 127.0.0.1:5432, as for the test suites). The database named
// in CHECK_DATABASE_URL is WIPED, so its name must end in "_chain_check".
// VERBOSE=1 shows the server's error log.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Contract, HDNodeWallet, JsonRpcProvider, Mnemonic, Wallet, ZeroHash, keccak256, toUtf8Bytes } from "ethers";

const backend = path.resolve(__dirname, "..");
const contracts = path.resolve(backend, "../contracts");
const hardhat = path.join(contracts, "node_modules/hardhat/internal/cli/bootstrap.js");
const DATABASE_URL = process.env.CHECK_DATABASE_URL ?? "postgresql://nftp:nftp_dev@127.0.0.1:5432/aurum_chain_check";
if (!new URL(DATABASE_URL).pathname.endsWith("_chain_check")) throw new Error('CHECK_DATABASE_URL must name a database ending in "_chain_check"');

type Json = Record<string, any>;
interface Deployment { voucher: string; credit: string; minter: string; guardian: string }
const tmp = mkdtempSync(path.join(os.tmpdir(), "aurum-chain-check-"));
const children = new Set<ChildProcess>();
let failures = 0;

function check(name: string, ok: boolean, detail?: unknown): void {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok || detail === undefined ? "" : `  got ${JSON.stringify(detail)}`}`);
  if (!ok) failures++;
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

/** Start a node script; resolves when its output matches `ready`, or with its exit code. */
function start(args: string[], cwd: string, env: Record<string, string>, ready: RegExp): Promise<{ child: ChildProcess; code: number | null; out: string }> {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  children.add(child);
  return new Promise((resolve) => {
    let out = "";
    const seen = (b: Buffer) => {
      out = (out + b).slice(-20_000);
      if (ready.test(out)) resolve({ child, code: null, out });
    };
    child.stdout!.on("data", seen);
    child.stderr!.on("data", seen);
    child.on("exit", (code) => {
      children.delete(child);
      resolve({ child, code: code ?? 1, out });
    });
  });
}

const stop = (child: ChildProcess) =>
  new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once("exit", () => resolve());
    child.kill();
  });

async function until<T>(what: string, get: () => Promise<T>, done: (v: T) => boolean, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await get();
    if (done(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}; last value ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function main(): Promise<void> {
  const [chainPort, apiPort] = [await freePort(), await freePort()];
  const CHAIN_RPC = `http://127.0.0.1:${chainPort}`;
  const API = `http://127.0.0.1:${apiPort}`;
  const deploymentFile = path.join(tmp, "deployment.json");

  const startChain = async () => {
    const node = await start([hardhat, "node", "--hostname", "127.0.0.1", "--port", String(chainPort)], contracts, {}, /Started HTTP/);
    if (node.code !== null) throw new Error(`hardhat node exited: ${node.out.slice(-800)}`);
    execFileSync(process.execPath, [hardhat, "run", "--no-compile", "scripts/deploy-demo.ts", "--network", "localhost"], {
      cwd: contracts,
      env: { ...process.env, CHAIN_RPC, DEMO_DEPLOYMENT_FILE: deploymentFile },
      stdio: "pipe",
    });
    return node.child;
  };
  const deployed = () => JSON.parse(readFileSync(deploymentFile, "utf8")) as Deployment;

  execFileSync(process.execPath, [path.join(backend, "node_modules/prisma/build/index.js"), "db", "push", "--force-reset", "--skip-generate"], {
    cwd: backend,
    env: { ...process.env, DATABASE_URL },
    stdio: "pipe",
  });
  let node = await startChain();
  const dep = deployed();

  // Hardhat's published development accounts: worthless anywhere but here.
  const phrase = Mnemonic.fromPhrase("test test test test test test test test test test test junk");
  const devWallet = (address: string) =>
    Array.from({ length: 10 }, (_, i) => HDNodeWallet.fromMnemonic(phrase, `m/44'/60'/0'/0/${i}`)).find((w) => w.address === address)!;
  const env = {
    NODE_ENV: "development",
    PORT: String(apiPort),
    DATABASE_URL,
    JWT_SECRET: "chain-check-secret-chain-check-secret-chain-check",
    CHAIN_RPC,
    CONTRACT_ADDRESS: dep.voucher,
    CREDIT_ADDRESS: dep.credit,
    MINTER_PRIVATE_KEY: devWallet(dep.minter).privateKey,
    SIWE_DOMAIN: `localhost:${apiPort}`,
    SIWE_URI: `http://localhost:${apiPort}`,
    MINT_WORKER_INTERVAL_MS: "1000",
    DEMO_LAN: "false",
    WEB_DIST: "",
  };
  const serverArgs = ["--import", "tsx", "src/server.ts"];

  // The server must refuse a chain that is not 31337.
  const otherChain = http.createServer((_q, r) => r.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x89" })));
  await new Promise<void>((r) => otherChain.listen(0, "127.0.0.1", r));
  const refused = await start(serverArgs, backend, { ...env, CHAIN_RPC: `http://127.0.0.1:${(otherChain.address() as AddressInfo).port}` }, /listening/);
  check("server refuses to start on chain 137", refused.code === 1 && /Refusing to start/.test(refused.out), refused.out.slice(-300));
  otherChain.closeAllConnections();
  await new Promise((r) => otherChain.close(r));

  const api = await start(serverArgs, backend, env, /listening/);
  if (api.code !== null) throw new Error(`API exited: ${api.out.slice(-1500)}`);
  api.child.stderr!.on("data", (b: Buffer) => process.env.VERBOSE && process.stderr.write(b));

  // Everything below goes through the API's own address, as a browser would.
  const config = (await (await fetch(`${API}/demo/config`)).json()) as Json;
  check("/demo/config names the deployed contracts", config.voucherAddress === dep.voucher && config.creditAddress === dep.credit, config);
  const provider = new JsonRpcProvider(`${API}/rpc`, 31337, { staticNetwork: true, batchMaxCount: 10, cacheTimeout: -1 });
  provider.pollingInterval = 250;
  const voucherAbi = [
    "function recordHashOf(uint256) view returns (bytes32)",
    "function redeem(uint256)",
    "function safeTransferFrom(address,address,uint256,uint256,bytes)",
    "function pause()",
    "function unpause()",
    "function freezeToken(uint256)",
    "function voidToken(address,uint256)",
    "function VOID_DELAY() view returns (uint256)",
    "event SimulatedPurchaseCommitted(address indexed user,uint256 coinsAdded,bytes32 receiptHash,uint256 timestamp)",
  ];
  const voucher = new Contract(dep.voucher, voucherAbi, provider);
  const credit = new Contract(dep.credit, ["function balanceOf(address) view returns (uint256)"], provider);

  const player = async () => {
    const wallet = Wallet.createRandom().connect(provider);
    const { message } = (await (await fetch(`${API}/auth/nonce?address=${wallet.address}`)).json()) as { message: string };
    const verified = (await (
      await fetch(`${API}/auth/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: wallet.address, message, signature: await wallet.signMessage(message) }),
      })
    ).json()) as { token: string };
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${verified.token}` };
    const call = async (method: string, url: string, body?: object): Promise<Json> =>
      (await fetch(API + url, { method, headers, body: body && JSON.stringify(body) })).json() as Promise<Json>;
    const post = (url: string, body: object = {}) => call("POST", url, body);
    for (const step of [{ step: "identity" }, { step: "age" }, { step: "region", region: "DEMO-A" }]) await post("/compliance/simulate", step);
    const nft = async (id: string) => ((await call("GET", "/nfts")) as unknown as Json[]).find((v) => v.id === id);
    const cashOut = async (coins: number) => {
      const { voucherId } = await post("/wallet/cashout", { coinsToCashout: coins });
      return (await until("mint", () => nft(voucherId), (v) => v?.status === "live"))!;
    };
    return { wallet, post, nft, cashOut };
  };

  const [alice, bob] = [await player(), await player()];
  const bought = await alice.post("/demo/purchase", { packId: "coins-1000", idempotencyKey: "chain-check-1" });
  check("simulated purchase credits 1000 coins", bought.coinBalance === 1000, bought);
  const commits = await until("purchase commit", () => voucher.queryFilter(voucher.filters.SimulatedPurchaseCommitted(alice.wallet.address)), (l) => l.length > 0);
  check("purchase is committed on-chain once", commits.length === 1 && (commits[0] as unknown as Json).args.coinsAdded === 1000n);

  for (let i = 0; i < 3; i++) {
    const { sessionId } = await alice.post("/roulette/start-session");
    await alice.post("/roulette/spin", { sessionId, bets: [{ type: "red", amount: 10 }] });
  }

  const v = await alice.cashOut(500);
  const pub = (await (await fetch(`${API}/vouchers/${v.tokenId}/record`)).json()) as Json;
  check("record covers the three rounds and the purchase", pub.record.totals.rounds === 3 && pub.record.totals.staked === 30 && pub.record.purchases.coins === 1000, pub.record);
  const onChain = (await voucher.recordHashOf(v.tokenId)) as string;
  check("hash of the served record equals recordHashOf on-chain", onChain !== ZeroHash && onChain === keccak256(toUtf8Bytes(pub.canonical)) && onChain === v.recordHash, { onChain, served: pub.recordHash });
  const mintTx = await provider.getTransaction(v.txHash);
  check("the minter pays no gas price", mintTx?.maxFeePerGas === 0n, mintTx?.maxFeePerGas?.toString());

  // Player transactions: signed locally, library-default fees, sent through /rpc from wallets that hold no ETH.
  const send = async (who: typeof alice, fn: string, ...args: unknown[]) => (await (voucher.connect(who.wallet) as Contract).getFunction(fn)(...args)).wait();
  check("player wallets hold no ETH", (await provider.getBalance(alice.wallet.address)) === 0n);
  await send(alice, "safeTransferFrom", alice.wallet.address, bob.wallet.address, v.tokenId, 1n, "0x");
  check("sender sees it transferred", (await until("transfer", () => alice.nft(v.id), (x) => x?.status !== "live"))?.status === "transferred");
  check("recipient sees it live", (await bob.nft(v.id))?.status === "live");
  await send(bob, "redeem", v.tokenId);
  check("both see it redeemed", (await until("redeem", () => bob.nft(v.id), (x) => x?.status !== "live"))?.status === "redeemed" && (await alice.nft(v.id))?.status === "redeemed");
  check("recipient holds 5.00 DEMO", (await credit.balanceOf(bob.wallet.address)) === 5_000_000n);
  const revert = await send(alice, "redeem", v.tokenId).then(() => "no error", (e: Json) => (e.reason as string) ?? e.message);
  check("a second redeem fails with the contract's reason", revert === "Not owner or already redeemed", revert);

  const rpc = async (method: string, params: unknown[] = []) =>
    (await (await fetch(`${API}/rpc`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as Json;
  for (const m of ["eth_accounts", "eth_sendTransaction", "hardhat_setBalance", "evm_mine", "debug_traceTransaction"]) {
    check(`/rpc refuses ${m}`, (await rpc(m)).error?.code === -32601);
  }

  // Lose the chain, then start a fresh one with the same contract addresses.
  const kept = await alice.cashOut(100);
  await stop(node);
  const down = await until("outage notice", () => alice.nft(kept.id), (x) => x?.statusError !== null);
  check("chain down: status is marked stale", down?.statusError?.code === "CHAIN_UNREACHABLE", down);
  node = await startChain();
  check("the new chain has the same contract address", deployed().voucher === dep.voucher);
  const lost = await until("reset notice", () => alice.nft(kept.id), (x) => x?.status === "chain_reset");
  check("chain restarted: the old voucher says so", lost?.statusError?.code === "CHAIN_RESET", lost);
  const fresh = await alice.cashOut(150);
  check("a new cash-out mints on the new chain, reusing token id 0", fresh.tokenId === "0" && (await voucher.recordHashOf(0n)) === fresh.recordHash, fresh);
  check("the first voucher, also token id 0, is not confused with it", (await alice.nft(v.id))?.status === "chain_reset");

  // Guardian actions, sent straight to the node (time travel is not available through /rpc).
  const direct = new JsonRpcProvider(CHAIN_RPC, 31337, { staticNetwork: true, cacheTimeout: -1 });
  direct.pollingInterval = 100;
  const guardian = new Contract(dep.voucher, voucherAbi, devWallet(dep.guardian).connect(direct));
  const act = async (fn: string, ...args: unknown[]) => (await guardian.getFunction(fn)(...args)).wait();
  await act("pause");
  await act("freezeToken", 0n);
  await act("unpause");
  check("a frozen voucher is shown as frozen", (await until("freeze", () => alice.nft(fresh.id), (x) => x?.status !== "live"))?.status === "frozen");
  await direct.send("evm_increaseTime", [Number(await guardian.VOID_DELAY()) + 1]);
  await direct.send("evm_mine", []);
  await act("voidToken", alice.wallet.address, 0n);
  check("a voided voucher is shown as voided", (await until("void", () => alice.nft(fresh.id), (x) => x?.status !== "frozen"))?.status === "voided");
  provider.destroy();
  direct.destroy();
}

main()
  .catch((err) => {
    failures++;
    console.error(err);
  })
  .finally(async () => {
    await Promise.all([...children].map(stop));
    rmSync(tmp, { recursive: true, force: true });
    console.log(failures ? `\n${failures} check(s) failed` : "\nAll chain checks passed");
    process.exit(failures ? 1 : 0);
  });
