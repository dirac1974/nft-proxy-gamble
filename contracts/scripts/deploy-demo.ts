import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

/**
 * Deploys the simulated-value demo to a running local node (`npm run node`):
 *   npm run deploy:demo
 *
 * Env (both optional):
 *   CHAIN_RPC             loopback URL of the node, default http://127.0.0.1:8545 (see hardhat.config.ts)
 *   DEMO_DEPLOYMENT_FILE  output path, default deployments/demo.local.json (git-ignored)
 *
 * Accounts are the node's own unlocked dev accounts: #0 deployer, #1 admin, #2 minter, #3 guardian.
 * The deployer ends up with no role and no credit.
 */
const DEMO_CHAIN_ID = 31337n;
const FLOAT = ethers.parseUnits("10000000", 6); // 10,000,000 DEMO
const DAILY_MINT_CAP_COINS = 10_000_000n; // 100,000 DEMO of vouchers per rolling 24h

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`Deployment check failed: ${what}`);
}

async function main() {
  if (network.name !== "localhost") {
    throw new Error(`Run with --network localhost (got "${network.name}").`);
  }
  // Ask the node itself, not the config.
  check(BigInt(await network.provider.send("eth_chainId")) === DEMO_CHAIN_ID, "node must be chain 31337");

  const [deployer, admin, minter, guardian] = await ethers.getSigners();

  const credit = await (await ethers.getContractFactory("DemoCredit", deployer)).deploy(admin.address);
  await credit.waitForDeployment();
  const voucher = await (await ethers.getContractFactory("DemoPlayVoucher", deployer)).deploy(
    await credit.getAddress(),
    admin.address,
    DAILY_MINT_CAP_COINS,
    minter.address,
    guardian.address
  );
  await voucher.waitForDeployment();
  await (await credit.connect(admin).mint(await voucher.getAddress(), FLOAT)).wait();

  const [ADMIN, MINTER, PAUSER] = await Promise.all([
    voucher.DEFAULT_ADMIN_ROLE(),
    voucher.MINTER_ROLE(),
    voucher.PAUSER_ROLE(),
  ]);
  for (const role of [ADMIN, MINTER, PAUSER]) {
    check(!(await voucher.hasRole(role, deployer.address)), "deployer must hold no role");
  }
  check((await voucher.defaultAdmin()) === admin.address, "voucher admin");
  check((await credit.owner()) === admin.address, "credit owner");
  check(await voucher.hasRole(MINTER, minter.address), "minter role");
  check(await voucher.hasRole(PAUSER, guardian.address), "guardian role");
  check((await voucher.freeLiquidity()) === FLOAT, "voucher float");

  const deployment = {
    chainId: Number(DEMO_CHAIN_ID),
    voucher: await voucher.getAddress(),
    credit: await credit.getAddress(),
    admin: admin.address,
    minter: minter.address,
    guardian: guardian.address,
    deployedAt: new Date().toISOString(),
  };
  const outFile = path.resolve(
    process.env.DEMO_DEPLOYMENT_FILE || path.join(__dirname, "..", "deployments", "demo.local.json")
  );
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(deployment, null, 2) + "\n");

  console.log(JSON.stringify(deployment, null, 2));
  console.log(`Demo contracts deployed. No real money. Written to ${outFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
