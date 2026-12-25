import { expect } from "chai";
import hre, { ethers } from "hardhat";
import { HardhatEthersProvider } from "@nomicfoundation/hardhat-ethers/internal/hardhat-ethers-provider";
import { createProvider } from "hardhat/internal/core/providers/construction";
import { JsonRpcServer } from "hardhat/internal/hardhat-network/jsonrpc/server";
import type { EthereumProvider } from "hardhat/types";

/**
 * The lock is tested on real second networks, not a mock of block.chainid:
 *  - `fresh`: an empty in-process Hardhat network with another chain id (constructor lock);
 *  - `fork`:  a network with another chain id that forks this one, so the very same deployed contracts,
 *             roles, float and voucher exist there. Only the chain id differs (runtime lock).
 */
const OTHER_CHAIN_ID = 137;
const GAME = ethers.encodeBytes32String("wallet-cashout");
const RECORD = ethers.id("record");
// 12 rounds, 340 staked, 295 won, blackjack and baccarat.
const PLAY = ethers.solidityPacked(["uint32", "uint96", "uint96", "uint32"], [12, 340, 295, 0b100010]);
const FREE = { gasPrice: 0, gasLimit: 5_000_000 };

async function otherNetwork(forkUrl?: string): Promise<EthereumProvider> {
  const hardhat = {
    ...hre.config.networks.hardhat,
    chainId: OTHER_CHAIN_ID,
    // Pin the block. By default Hardhat forks some blocks behind the head, so whether this contract existed yet
    // depended on how many blocks earlier test files had mined, and their order differs between Windows and Linux.
    forking: forkUrl ? { enabled: true, url: forkUrl, httpHeaders: {}, blockNumber: await ethers.provider.getBlockNumber() } : undefined,
  };
  return createProvider(
    { ...hre.config, networks: { ...hre.config.networks, hardhat } } as typeof hre.config,
    "hardhat",
    hre.artifacts
  ) as Promise<EthereumProvider>;
}

describe("chain lock (31337 only)", function () {
  this.timeout(60_000);

  it("both constructors revert LocalChainOnly on another chain id", async function () {
    const provider = new HardhatEthersProvider(await otherNetwork(), "other");
    expect((await provider.getNetwork()).chainId).to.equal(BigInt(OTHER_CHAIN_ID));
    const signer = await provider.getSigner(0);
    const Credit = await ethers.getContractFactory("DemoCredit", signer as any);
    const Voucher = await ethers.getContractFactory("DemoPlayVoucher", signer as any);
    await expect(Credit.deploy(signer.address, FREE)).to.be.revertedWithCustomError(Credit, "LocalChainOnly");
    await expect(
      Voucher.deploy(signer.address, signer.address, 1_000, ethers.ZeroAddress, ethers.ZeroAddress, FREE)
    ).to.be.revertedWithCustomError(Voucher, "LocalChainOnly");
  });

  describe("state forked onto another chain id", function () {
    let server: JsonRpcServer;
    let credit: any, voucher: any; // same addresses, connected to the fork
    let local: { credit: any; voucher: any };
    let signers: any[];

    before(async function () {
      const [admin, minter, guardian, user] = await ethers.getSigners();
      const c: any = await (await ethers.getContractFactory("DemoCredit")).deploy(admin.address);
      const v: any = await (await ethers.getContractFactory("DemoPlayVoucher")).deploy(
        await c.getAddress(), admin.address, 1_000_000, minter.address, guardian.address
      );
      await c.connect(admin).mint(await v.getAddress(), 10n ** 12n);
      await c.connect(admin).mint(user.address, 1_000n);
      await v.connect(minter).mint(user.address, 500, GAME, ethers.id("s0"), RECORD, PLAY);
      local = { credit: c, voucher: v };

      server = new JsonRpcServer({ hostname: "127.0.0.1", port: 0, provider: hre.network.provider });
      const { port } = await server.listen();
      const provider = new HardhatEthersProvider(await otherNetwork(`http://127.0.0.1:${port}`), "fork");
      await provider.send("evm_mine", []); // eth_call needs a block of the fork's own, not the forked one
      expect((await provider.getNetwork()).chainId).to.equal(BigInt(OTHER_CHAIN_ID));
      signers = await Promise.all([0, 1, 2, 3, 4].map((i) => provider.getSigner(i)));
      credit = c.connect(signers[0]);
      voucher = v.connect(signers[0]);
    });

    after(async function () {
      // The fork keeps its HTTP connections alive, which would otherwise block close().
      (server as any)?._httpServer.closeAllConnections();
      await server?.close();
    });

    it("the fork really carries the state, so only the chain id can be the reason for a revert", async function () {
      const [, minter, , user] = signers;
      expect(await voucher.coinBalance(0)).to.equal(500n);
      expect(await voucher.balanceOf(user.address, 0)).to.equal(1n);
      expect(await voucher.hasRole(await voucher.MINTER_ROLE(), minter.address)).to.equal(true);
      expect(await credit.balanceOf(user.address)).to.equal(1_000n);
    });

    it("mint, redeem, transfers, void and purchases all revert LocalChainOnly", async function () {
      const [admin, minter, guardian, user, other] = signers;
      const attempts: Record<string, () => Promise<unknown>> = {
        "voucher.mint": () => voucher.connect(minter).mint(user.address, 500, GAME, ethers.id("s1"), RECORD, PLAY, FREE),
        "voucher.redeem": () => voucher.connect(user).redeem(0, FREE),
        "voucher.safeTransferFrom": () =>
          voucher.connect(user).safeTransferFrom(user.address, other.address, 0, 1, "0x", FREE),
        "voucher.safeBatchTransferFrom": () =>
          voucher.connect(user).safeBatchTransferFrom(user.address, other.address, [0], [1], "0x", FREE),
        "voucher.commitPurchase": () => voucher.connect(minter).commitPurchase(user.address, 1, RECORD, FREE),
        "credit.mint": () => credit.connect(admin).mint(user.address, 1, FREE),
        "credit.transfer": () => credit.connect(user).transfer(other.address, 1, FREE),
      };
      for (const [name, attempt] of Object.entries(attempts)) {
        await expect(attempt(), name).to.be.revertedWithCustomError(
          name.startsWith("credit") ? credit : voucher,
          "LocalChainOnly"
        );
      }
      await credit.connect(user).approve(other.address, 1, FREE);
      await expect(
        credit.connect(other).transferFrom(user.address, other.address, 1, FREE)
      ).to.be.revertedWithCustomError(credit, "LocalChainOnly");

      // Void is a burn. Get a voucher to the point where only the chain id stands in the way.
      await voucher.connect(guardian).pause(FREE);
      await voucher.connect(guardian).freezeToken(0, FREE);
      await guardian.provider.send("evm_increaseTime", [24 * 60 * 60]);
      await expect(voucher.connect(guardian).voidToken(user.address, 0, FREE))
        .to.be.revertedWithCustomError(voucher, "LocalChainOnly");
    });

    it("control: the same calls succeed on 31337", async function () {
      const [, , , user, other] = await ethers.getSigners();
      await local.credit.connect(user).transfer(other.address, 1);
      await local.voucher.connect(user).safeTransferFrom(user.address, other.address, 0, 1, "0x");
      await local.voucher.connect(other).redeem(0);
      expect(await local.voucher.statusOf(0)).to.equal(2n);
    });
  });
});

describe("network config", function () {
  it("offers only the local chain, with no explorer or private key", function () {
    expect(Object.keys(hre.config.networks).sort()).to.deep.equal(["hardhat", "localhost"]);
    for (const net of Object.values(hre.config.networks)) expect(net.chainId).to.equal(31337);
    expect(new URL((hre.config.networks.localhost as any).url).hostname).to.equal("127.0.0.1");
    expect(hre.config.networks.localhost.accounts).to.equal("remote"); // the node's own accounts
    expect((hre.userConfig as any).etherscan).to.equal(undefined);
  });
});
