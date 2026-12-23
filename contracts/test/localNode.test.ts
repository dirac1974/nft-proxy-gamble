import { expect } from "chai";
import hre, { ethers } from "hardhat";
import { ChildProcess, spawn } from "child_process";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";

/**
 * End to end against a real `hardhat node` process: deploy with scripts/deploy-demo.ts through
 * `--network localhost`, then use wallets that have never held any ETH. Set NODE_PORT to pin the port.
 */
const ROOT = path.join(__dirname, "..");
const HARDHAT = path.join(ROOT, "node_modules", "hardhat", "internal", "cli", "cli.js");
const GAME = ethers.encodeBytes32String("wallet-cashout");
const RECORD = ethers.id("record");
// 12 rounds, 340 staked, 295 won, blackjack and baccarat.
const PLAY = ethers.solidityPacked(["uint32", "uint96", "uint96", "uint32"], [12, 340, 295, 0b100010]);
const FREE = { gasPrice: 0 };

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

function start(args: string[], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [HARDHAT, ...args], { cwd: ROOT, env: { ...process.env, ...env } });
  const run = { child, output: "" };
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (run.output += d));
  return run;
}

const exitCode = (child: ChildProcess) =>
  new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));

describe("live local node: deploy script and zero-ETH wallets", function () {
  this.timeout(120_000);
  let node: ReturnType<typeof start>;
  let provider: any, url: string, dir: string, deployment: any, voucher: any, credit: any;

  before(async function () {
    // The child processes would load coverage-instrumented artifacts.
    if ((hre as any).__SOLIDITY_COVERAGE_RUNNING) this.skip();
    const port = Number(process.env.NODE_PORT) || (await freePort());
    url = `http://127.0.0.1:${port}`;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "demo-deploy-"));
    node = start(["node", "--hostname", "127.0.0.1", "--port", String(port)]);
    while (!node.output.includes("Started HTTP")) {
      if (node.child.exitCode !== null) throw new Error(`hardhat node exited:\n${node.output}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    const file = path.join(dir, "nested", "demo.local.json");
    const deploy = start(["run", "--no-compile", "scripts/deploy-demo.ts", "--network", "localhost"], {
      CHAIN_RPC: url,
      DEMO_DEPLOYMENT_FILE: file,
    });
    expect(await exitCode(deploy.child), deploy.output).to.equal(0);
    deployment = JSON.parse(fs.readFileSync(file, "utf8"));
    provider = new ethers.JsonRpcProvider(url, undefined, { cacheTimeout: -1, pollingInterval: 50 });
    voucher = await ethers.getContractAt("DemoPlayVoucher", deployment.voucher, await provider.getSigner(deployment.minter));
    credit = await ethers.getContractAt("DemoCredit", deployment.credit, provider);
  });

  after(async function () {
    provider?.destroy();
    if (node && node.child.exitCode === null) {
      const done = exitCode(node.child);
      node.child.kill();
      await done;
    }
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it("writes exactly the specified deployment file, with separate accounts and a funded float", async function () {
    expect(Object.keys(deployment)).to.deep.equal([
      "chainId", "voucher", "credit", "admin", "minter", "guardian", "deployedAt",
    ]);
    expect(deployment.chainId).to.equal(31337);
    const deployer = (await provider.getSigner(0)).address;
    expect(new Set([deployer, deployment.admin, deployment.minter, deployment.guardian]).size).to.equal(4);
    expect(await credit.balanceOf(deployment.voucher)).to.equal(ethers.parseUnits("10000000", 6));
    expect(await voucher.creditToken()).to.equal(deployment.credit);
  });

  it("a wallet with zero ETH can receive, transfer and redeem", async function () {
    const alice = ethers.Wallet.createRandom(provider);
    const bob = ethers.Wallet.createRandom(provider);
    for (const session of ["a", "b"]) {
      await (await voucher.mint(alice.address, 1250, GAME, ethers.id(session), RECORD, PLAY, FREE)).wait();
    }
    await (await voucher.connect(alice).safeTransferFrom(alice.address, bob.address, 0, 1, "0x", FREE)).wait();
    await (await voucher.connect(bob).redeem(0, FREE)).wait();
    // EIP-1559 form, as viem sends it.
    await (await voucher.connect(alice).redeem(1, { maxFeePerGas: 0, maxPriorityFeePerGas: 0 })).wait();
    expect(await credit.balanceOf(alice.address)).to.equal(12_500_000n);
    expect(await credit.balanceOf(bob.address)).to.equal(12_500_000n);
    for (const w of [alice, bob]) expect(await provider.getBalance(w.address)).to.equal(0n);
    expect(await provider.getTransactionCount(alice.address)).to.equal(2); // really sent by the wallet
  });

  it("base fee stays zero even after the largest transaction a client can send", async function () {
    const hog = ethers.Wallet.createRandom(provider);
    // INVALID opcode as init code burns the entire gas limit; 2^24 is the per-transaction cap.
    const send = (gasLimit: number) => hog.sendTransaction({ data: "0xfe", gasLimit, ...FREE });
    await expect(send(2 ** 24 + 1)).to.be.rejected;
    await send(2 ** 24).catch(() => undefined); // the node reports the revert but mines the block
    const block = await provider.getBlock("latest");
    expect(block.gasUsed).to.equal(BigInt(2 ** 24));
    await provider.send("evm_mine", []);
    expect((await provider.getBlock("latest")).baseFeePerGas).to.equal(0n);
  });

  it("refuses to run anywhere but localhost, and refuses a non-loopback CHAIN_RPC", async function () {
    const wrongNetwork = start(["run", "--no-compile", "scripts/deploy-demo.ts"]);
    const remote = start(["run", "--no-compile", "scripts/deploy-demo.ts", "--network", "localhost"], {
      CHAIN_RPC: "https://rpc.example.com",
    });
    const unknown = start(["run", "--no-compile", "scripts/deploy-demo.ts", "--network", "polygon"]);
    expect(await Promise.all([wrongNetwork, remote, unknown].map((r) => exitCode(r.child)))).to.deep.equal([1, 1, 1]);
    expect(wrongNetwork.output).to.contain("Run with --network localhost");
    expect(remote.output).to.contain("CHAIN_RPC must be an http loopback address");
    expect(unknown.output).to.contain("HH100");
  });
});
