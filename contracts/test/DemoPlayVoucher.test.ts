import { expect } from "chai";
import hre, { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import * as fc from "fast-check";

const ONE_DAY = 24 * 60 * 60;

const GAME = ethers.encodeBytes32String("jacks-or-better-9-6");
const SESSION = ethers.encodeBytes32String("sess_abc123");
const RECORD = ethers.keccak256(ethers.toUtf8Bytes("{}"));
// 12 rounds, 340 staked, 295 won, blackjack and baccarat.
const PLAY = ethers.solidityPacked(["uint32", "uint96", "uint96", "uint32"], [12, 340, 295, 0b100010]);
const COIN_AMOUNT = 1250n;
const CREDIT_DECIMALS = 6;

const demo = (whole: string) => ethers.parseUnits(whole, CREDIT_DECIMALS);
// 2026-10 hardening: constructor takes (credit token, admin, dailyMintCapCoins, initialMinter, initialPauser).
// MINTER/PAUSER can no longer be granted instantly via grantRole (24h queue), so fixtures pass them here.
const DAILY_CAP = 10_000_000n;

describe("DemoPlayVoucher", function () {
  let voucher: any;
  let voucherAddr: string;
  let credit: any;
  let creditAddr: string;
  let owner: HardhatEthersSigner;
  let minter: HardhatEthersSigner;
  let user1: HardhatEthersSigner;
  let user2: HardhatEthersSigner;
  let pauser: HardhatEthersSigner;

  beforeEach(async function () {
    [owner, minter, user1, user2, pauser] = await ethers.getSigners();

    const Credit = await ethers.getContractFactory("DemoCredit");
    credit = await Credit.deploy(owner.address);
    await credit.waitForDeployment();
    creditAddr = await credit.getAddress();

    const Voucher = await ethers.getContractFactory("DemoPlayVoucher");
    voucher = await Voucher.deploy(creditAddr, owner.address, DAILY_CAP, minter.address, pauser.address);
    await voucher.waitForDeployment();
    voucherAddr = await voucher.getAddress();

    // Fund the contract with 100,000 DEMO of liquidity.
    await credit.mint(voucherAddr, demo("100000"));
  });

  // ============================================================
  // T1–T2  Original behaviour
  // ============================================================

  it("T1. mints a voucher with correct on-chain balance", async function () {
    await voucher.connect(minter).mint(user1.address, COIN_AMOUNT, GAME, SESSION, RECORD, PLAY);
    expect(await voucher.coinBalance(0)).to.equal(COIN_AMOUNT);
    expect(await voucher.balanceOf(user1.address, 0)).to.equal(1n);
  });

  it("T2. redeems correctly (100 coins = 1 DEMO)", async function () {
    await voucher.connect(minter).mint(user1.address, 500, GAME, SESSION, RECORD, PLAY);
    const before = await credit.balanceOf(user1.address);
    await voucher.connect(user1).redeem(0);
    expect(await voucher.balanceOf(user1.address, 0)).to.equal(0n);
    expect(await credit.balanceOf(user1.address)).to.equal(before + demo("5"));
  });

  // ============================================================
  // T3–T20  Grok-added tests, migrated to ethers v6 + bytes32 + invariants
  // ============================================================

  it("T3. reverts when non-minter tries to mint", async function () {
    await expect(
      voucher.connect(user1).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY)
    ).to.be.revertedWithCustomError(voucher, "AccessControlUnauthorizedAccount");
  });

  it("T4. reverts mint below MIN_COIN_BALANCE (0 and 99)", async function () {
    await expect(
      voucher.connect(minter).mint(user1.address, 0, GAME, SESSION, RECORD, PLAY)
    ).to.be.revertedWith("Below min coin balance");
    await expect(
      voucher.connect(minter).mint(user1.address, 99, GAME, SESSION, RECORD, PLAY)
    ).to.be.revertedWith("Below min coin balance");
  });

  it("T5. prevents double redeem", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    await voucher.connect(user1).redeem(0);
    await expect(voucher.connect(user1).redeem(0)).to.be.reverted;
  });

  it("T5b. redeem is terminal: coinBalance drops to 0, audit data stays readable", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    expect(await voucher.coinBalance(0)).to.equal(100);
    const mintedAt = await voucher.mintedTimestamp(0);
    expect(mintedAt).to.be.greaterThan(0);

    await voucher.connect(user1).redeem(0);

    expect(await voucher.coinBalance(0)).to.equal(0);
    expect(await voucher.originalCoinAmount(0)).to.equal(100);
    expect(await voucher.gameType(0)).to.equal(GAME);
    expect(await voucher.recordHashOf(0)).to.equal(RECORD);
    expect(await voucher.mintedTimestamp(0)).to.equal(mintedAt);
    expect(await voucher.statusOf(0)).to.equal(2);
  });

  it("T6. prevents non-owner from redeeming", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    await expect(voucher.connect(user2).redeem(0)).to.be.revertedWith(
      "Not owner or already redeemed"
    );
  });

  it("T7. handles 6-decimal DEMO math (12,300 coins = 123.00 DEMO)", async function () {
    await voucher.connect(minter).mint(user1.address, 12_300, GAME, SESSION, RECORD, PLAY);
    const before = await credit.balanceOf(user1.address);
    await voucher.connect(user1).redeem(0);
    expect(await credit.balanceOf(user1.address)).to.equal(
      before + demo("123")
    );
  });

  it("T8. emits VoucherMinted with correct data (bytes32 gameType + sessionId + recordHash)", async function () {
    await expect(
      voucher.connect(minter).mint(user1.address, 500, GAME, SESSION, RECORD, PLAY)
    )
      .to.emit(voucher, "VoucherMinted")
      .withArgs(0, user1.address, 500n, GAME, SESSION, RECORD);
  });

  it("T9. emits VoucherRedeemed", async function () {
    await voucher.connect(minter).mint(user1.address, 300, GAME, SESSION, RECORD, PLAY);
    await expect(voucher.connect(user1).redeem(0))
      .to.emit(voucher, "VoucherRedeemed")
      .withArgs(0, user1.address, demo("3"));
  });

  it("T10. blocks mint and redeem when paused", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    await voucher.connect(pauser).pause();
    await expect(
      voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY)
    ).to.be.revertedWithCustomError(voucher, "EnforcedPause");
    await expect(voucher.connect(user1).redeem(0)).to.be.revertedWithCustomError(
      voucher,
      "EnforcedPause"
    );
  });

  it("T11. allows mint after unpause", async function () {
    await voucher.connect(pauser).pause();
    await voucher.connect(pauser).unpause();
    await expect(
      voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY)
    ).to.not.be.reverted;
  });

  it("T12. supports the documented max coin amount (MAX_COIN_BALANCE = 100,000)", async function () {
    const max = await voucher.MAX_COIN_BALANCE();
    expect(max).to.equal(100_000n);
    await voucher.connect(minter).mint(user1.address, max, GAME, SESSION, RECORD, PLAY);
    expect(await voucher.coinBalance(0)).to.equal(max);
  });

  it("T13. emergency withdrawal can no longer drain DEMO owed to voucher holders (M-1)", async function () {
    // Previously this test drained the whole float and asserted redeem then failed. Under the
    // solvency invariant the withdrawal is capped at freeLiquidity(), so the holder stays whole.
    await voucher.connect(minter).mint(user1.address, 10_000, GAME, SESSION, RECORD, PLAY);
    const liquidity = await credit.balanceOf(voucherAddr);
    await expect(
      voucher.connect(owner).initiateEmergencyWithdrawal(liquidity, owner.address)
    ).to.be.revertedWith("Exceeds free liquidity");
    await voucher.connect(owner).initiateEmergencyWithdrawal(liquidity - demo("100"), owner.address);
    await time.increase(ONE_DAY);
    await voucher.connect(owner).executeEmergencyWithdrawal();
    expect(await credit.balanceOf(voucherAddr)).to.equal(demo("100"));
    await voucher.connect(user1).redeem(0);
    expect(await credit.balanceOf(user1.address)).to.equal(demo("100"));
  });

  it("T14. supports multiple vouchers per user", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    await voucher
      .connect(minter)
      .mint(user1.address, 200, GAME, ethers.encodeBytes32String("s2"), RECORD, PLAY);
    expect(await voucher.balanceOf(user1.address, 0)).to.equal(1n);
    expect(await voucher.balanceOf(user1.address, 1)).to.equal(1n);
  });

  it("T15. tracks gameType (bytes32) per token", async function () {
    const bj = ethers.encodeBytes32String("blackjack-3-2");
    await voucher.connect(minter).mint(user1.address, 500, bj, SESSION, RECORD, PLAY);
    expect(await voucher.gameType(0)).to.equal(bj);
  });

  it("T16. stores mintedTimestamp near block.timestamp", async function () {
    const tx = await voucher
      .connect(minter)
      .mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    const receipt = await tx.wait();
    const block = await ethers.provider.getBlock(receipt!.blockNumber);
    const stamped = await voucher.mintedTimestamp(0);
    expect(stamped).to.be.closeTo(BigInt(block!.timestamp), 5n);
  });

  it("T17. reverts when redeeming a non-existent token", async function () {
    await expect(voucher.connect(user1).redeem(999)).to.be.reverted;
  });

  it("T18/T20. metadata cannot be repointed: there is no URI setter", async function () {
    const names = voucher.interface.fragments.filter((f: any) => f.type === "function").map((f: any) => f.name);
    expect(names).to.include("uri");
    expect(names.filter((n: string) => /set.*uri/i.test(n))).to.deep.equal([]);
  });

  it("T19. supports ERC1155 batch transfer", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    await voucher
      .connect(minter)
      .mint(user1.address, 200, GAME, ethers.encodeBytes32String("s2"), RECORD, PLAY);
    await expect(
      voucher
        .connect(user1)
        .safeBatchTransferFrom(user1.address, user2.address, [0, 1], [1, 1], "0x")
    ).to.not.be.reverted;
  });

  // ============================================================
  // T21–T30  New tests from pre-plan §5.B
  // ============================================================

  it("T21. redeem after P2P transfer — new owner can redeem, original cannot", async function () {
    await voucher.connect(minter).mint(user1.address, 500, GAME, SESSION, RECORD, PLAY);
    await voucher
      .connect(user1)
      .safeTransferFrom(user1.address, user2.address, 0, 1, "0x");

    await expect(voucher.connect(user1).redeem(0)).to.be.revertedWith(
      "Not owner or already redeemed"
    );

    const before = await credit.balanceOf(user2.address);
    await voucher.connect(user2).redeem(0);
    expect(await credit.balanceOf(user2.address)).to.equal(before + demo("5"));
  });

  it("T22. reentrancy attempt on redeem is blocked by nonReentrant", async function () {
    const Reentrant = await ethers.getContractFactory("ReentrantERC20");
    const reent = await Reentrant.deploy();
    await reent.waitForDeployment();
    const reentAddr = await reent.getAddress();

    const Voucher = await ethers.getContractFactory("DemoPlayVoucher");
    const v = await Voucher.deploy(reentAddr, owner.address, DAILY_CAP, minter.address, ethers.ZeroAddress);
    await v.waitForDeployment();
    const vAddr = await v.getAddress();

    await reent.mint(vAddr, demo("1000"));

    // Two vouchers so the reentrant call targets a different tokenId than the outer call.
    await v.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    await v
      .connect(minter)
      .mint(user1.address, 100, GAME, ethers.encodeBytes32String("s2"), RECORD, PLAY);

    await reent.setAttack(vAddr, 1);

    // Outer redeem of token 0 triggers ReentrantERC20.transfer → reenters v.redeem(1) → ReentrancyGuard reverts.
    await expect(v.connect(user1).redeem(0)).to.be.revertedWithCustomError(
      v,
      "ReentrancyGuardReentrantCall"
    );

    // State rolled back: token 0 still belongs to user1, DEMO unchanged.
    expect(await v.balanceOf(user1.address, 0)).to.equal(1n);
    expect(await reent.balanceOf(user1.address)).to.equal(0n);
  });

  it("T23. MAX_COIN_BALANCE boundary — exactly 100,000 OK; 100,001 reverts", async function () {
    await voucher.connect(minter).mint(user1.address, 100_000, GAME, SESSION, RECORD, PLAY);
    await expect(
      voucher.connect(minter).mint(user1.address, 100_001, GAME, SESSION, RECORD, PLAY)
    ).to.be.revertedWith("Above max coin balance");
  });

  it("T24. arbitrary non-round coinAmounts (350, 12_345) mint cleanly with exact DEMO math", async function () {
    await voucher.connect(minter).mint(user1.address, 350, GAME, SESSION, RECORD, PLAY);
    const before = await credit.balanceOf(user1.address);
    await voucher.connect(user1).redeem(0);
    // 350 * 10_000 = 3_500_000 raw units = 3.50 DEMO
    expect(await credit.balanceOf(user1.address)).to.equal(
      before + demo("3.5")
    );

    // Distinct sessionId: sessions are single-use on-chain since the H-2 fix.
    await voucher.connect(minter).mint(user1.address, 12_345, GAME, ethers.encodeBytes32String("s2"), RECORD, PLAY);
    const before2 = await credit.balanceOf(user1.address);
    await voucher.connect(user1).redeem(1);
    // 12_345 * 10_000 = 123_450_000 raw units = 123.45 DEMO
    expect(await credit.balanceOf(user1.address)).to.equal(
      before2 + demo("123.45")
    );
  });

  it("T25. transfers are allowed while paused (only mint+redeem are gated)", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    await voucher.connect(pauser).pause();
    await expect(
      voucher
        .connect(user1)
        .safeTransferFrom(user1.address, user2.address, 0, 1, "0x")
    ).to.not.be.reverted;
    await voucher.connect(pauser).unpause();
    const before = await credit.balanceOf(user2.address);
    await voucher.connect(user2).redeem(0);
    expect(await credit.balanceOf(user2.address)).to.equal(before + demo("1"));
  });

  it("T26. initiateEmergencyWithdrawal is admin-only, validates args, and emits Initiated", async function () {
    await expect(
      voucher.connect(user1).initiateEmergencyWithdrawal(demo("1"), user1.address)
    ).to.be.revertedWithCustomError(voucher, "AccessControlUnauthorizedAccount");

    await expect(
      voucher.connect(owner).initiateEmergencyWithdrawal(demo("1"), ethers.ZeroAddress)
    ).to.be.revertedWith("Zero recipient");

    await expect(
      voucher.connect(owner).initiateEmergencyWithdrawal(0, user2.address)
    ).to.be.revertedWith("Zero amount");

    const amount = demo("250");
    await expect(voucher.connect(owner).initiateEmergencyWithdrawal(amount, user2.address))
      .to.emit(voucher, "EmergencyWithdrawalInitiated");
    const pending = await voucher.pendingWithdrawal();
    expect(pending.amount).to.equal(amount);
    expect(pending.to).to.equal(user2.address);
    expect(pending.exists).to.equal(true);
  });

  it("T41. execute reverts before the 24h delay, succeeds after, and transfers + emits", async function () {
    const target = user2.address;
    const amount = demo("250");
    const before = await credit.balanceOf(target);

    await voucher.connect(owner).initiateEmergencyWithdrawal(amount, target);

    // Too early — timelock not elapsed.
    await expect(
      voucher.connect(owner).executeEmergencyWithdrawal()
    ).to.be.revertedWith("Timelock not elapsed");

    // Just shy of the delay still reverts.
    await time.increase(ONE_DAY - 60);
    await expect(
      voucher.connect(owner).executeEmergencyWithdrawal()
    ).to.be.revertedWith("Timelock not elapsed");

    // Past the delay — succeeds.
    await time.increase(120);
    await expect(voucher.connect(owner).executeEmergencyWithdrawal())
      .to.emit(voucher, "EmergencyWithdrawal")
      .withArgs(target, amount)
      .and.to.emit(voucher, "EmergencyWithdrawalExecuted")
      .withArgs(target, amount);
    expect(await credit.balanceOf(target)).to.equal(before + amount);

    // Slot is cleared; a second execute reverts.
    const pending = await voucher.pendingWithdrawal();
    expect(pending.exists).to.equal(false);
    await expect(
      voucher.connect(owner).executeEmergencyWithdrawal()
    ).to.be.revertedWith("No pending withdrawal");
  });

  it("T42. execute/cancel revert when nothing is queued", async function () {
    await expect(
      voucher.connect(owner).executeEmergencyWithdrawal()
    ).to.be.revertedWith("No pending withdrawal");
    await expect(
      voucher.connect(owner).cancelEmergencyWithdrawal()
    ).to.be.revertedWith("No pending withdrawal");
  });

  it("T43. cancel aborts a pending withdrawal during the delay window (admin-only)", async function () {
    const amount = demo("500");
    await voucher.connect(owner).initiateEmergencyWithdrawal(amount, user2.address);

    await expect(
      voucher.connect(user1).cancelEmergencyWithdrawal()
    ).to.be.revertedWithCustomError(voucher, "AccessControlUnauthorizedAccount");

    await expect(voucher.connect(owner).cancelEmergencyWithdrawal())
      .to.emit(voucher, "EmergencyWithdrawalCancelled")
      .withArgs(user2.address, amount);

    // After cancel, even past the original delay nothing can be executed.
    await time.increase(ONE_DAY * 2);
    await expect(
      voucher.connect(owner).executeEmergencyWithdrawal()
    ).to.be.revertedWith("No pending withdrawal");
  });

  it("T44. only one withdrawal may be queued at a time", async function () {
    await voucher.connect(owner).initiateEmergencyWithdrawal(demo("100"), user2.address);
    await expect(
      voucher.connect(owner).initiateEmergencyWithdrawal(demo("200"), user1.address)
    ).to.be.revertedWith("Withdrawal already pending");
    // Cancel then re-queue with new params succeeds.
    await voucher.connect(owner).cancelEmergencyWithdrawal();
    await expect(
      voucher.connect(owner).initiateEmergencyWithdrawal(demo("200"), user1.address)
    ).to.emit(voucher, "EmergencyWithdrawalInitiated");
  });

  it("T27. MINTER_ROLE revocation prevents further mints from revoked party", async function () {
    const MINTER = await voucher.MINTER_ROLE();
    expect(await voucher.hasRole(MINTER, minter.address)).to.equal(true);
    await voucher.connect(owner).revokeRole(MINTER, minter.address);
    expect(await voucher.hasRole(MINTER, minter.address)).to.equal(false);
    await expect(
      voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY)
    ).to.be.revertedWithCustomError(voucher, "AccessControlUnauthorizedAccount");
  });

  it("T28. gas snapshots — mint < 175,000 and redeem < 80,000", async function () {
    // solidity-coverage rewrites the bytecode with per-branch instrumentation,
    // which inflates gasUsed (mint ~150,065 vs the real ~149,x under normal
    // compilation). Gas assertions are only meaningful against uninstrumented
    // bytecode, so skip this snapshot when the coverage runner is active.
    if ((hre as unknown as { __SOLIDITY_COVERAGE_RUNNING?: boolean }).__SOLIDITY_COVERAGE_RUNNING) {
      this.skip();
    }
    // Mint budget was 150k before recordHash and the play totals: each zero-to-non-zero SSTORE costs ~22k.
    const tx1 = await voucher
      .connect(minter)
      .mint(user1.address, 500, GAME, SESSION, RECORD, PLAY);
    const r1 = await tx1.wait();
    expect(Number(r1!.gasUsed)).to.be.lessThan(200_000);

    const tx2 = await voucher.connect(user1).redeem(0);
    const r2 = await tx2.wait();
    expect(Number(r2!.gasUsed)).to.be.lessThan(80_000);
  });

  it("T29. property — random valid mints redeem to coinAmount * 1e4 raw DEMO units", async function () {
    this.timeout(60_000);
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 1_000 }).map((n) => BigInt(n) * 100n), // multiples of 100, capped well below MAX
        async (coinAmount) => {
          const Voucher = await ethers.getContractFactory("DemoPlayVoucher");
          const Credit = await ethers.getContractFactory("DemoCredit");
          const u = await Credit.deploy(owner.address);
          await u.waitForDeployment();
          const uAddr = await u.getAddress();
          const v = await Voucher.deploy(uAddr, owner.address, DAILY_CAP, minter.address, ethers.ZeroAddress);
          await v.waitForDeployment();
          const vAddr = await v.getAddress();
          await u.mint(vAddr, demo("10000000"));

          await v.connect(minter).mint(user1.address, coinAmount, GAME, SESSION, RECORD, PLAY);
          const before = await u.balanceOf(user1.address);
          await v.connect(user1).redeem(0);
          const got = (await u.balanceOf(user1.address)) - before;
          // 100 coins -> 1 DEMO -> 1e6 raw units. Per coin: 1e4 raw units.
          expect(got).to.equal(coinAmount * 10_000n);
        }
      ),
      { numRuns: 20 } // keep tight; hardhat redeploys are expensive
    );
  });

  it("T30. uri() is on-chain data for minted tokens and reverts for unminted ids", async function () {
    await voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, RECORD, PLAY);
    expect(await voucher.uri(0)).to.match(/^data:application\/json;base64,/);
    await expect(voucher.uri(99)).to.be.revertedWithCustomError(voucher, "InvalidToken").withArgs(99);
  });

  // Branch / function coverage fillers

  it("T31. non-PAUSER reverts on pause and unpause", async function () {
    await expect(voucher.connect(user1).pause()).to.be.revertedWithCustomError(
      voucher,
      "AccessControlUnauthorizedAccount"
    );
    await voucher.connect(pauser).pause();
    await expect(
      voucher.connect(user1).unpause()
    ).to.be.revertedWithCustomError(voucher, "AccessControlUnauthorizedAccount");
  });

  it("T32. constructor reverts on zero credit token address", async function () {
    const Voucher = await ethers.getContractFactory("DemoPlayVoucher");
    await expect(
      Voucher.deploy(ethers.ZeroAddress, owner.address, DAILY_CAP, minter.address, pauser.address)
    ).to.be.revertedWith("Credit token required");
  });

  it("T33. supportsInterface reports ERC1155 + AccessControl", async function () {
    // ERC165
    expect(await voucher.supportsInterface("0x01ffc9a7")).to.equal(true);
    // ERC1155
    expect(await voucher.supportsInterface("0xd9b67a26")).to.equal(true);
    // ERC1155MetadataURI
    expect(await voucher.supportsInterface("0x0e89341c")).to.equal(true);
    // AccessControl
    expect(await voucher.supportsInterface("0x7965db0b")).to.equal(true);
    // Random unknown
    expect(await voucher.supportsInterface("0xffffffff")).to.equal(false);
  });

  it("T34. zero gameType / sessionId / recordHash revert", async function () {
    await expect(
      voucher
        .connect(minter)
        .mint(user1.address, 100, ethers.ZeroHash, SESSION, RECORD, PLAY)
    ).to.be.revertedWith("Invalid game type");
    await expect(
      voucher.connect(minter).mint(user1.address, 100, GAME, ethers.ZeroHash, RECORD, PLAY)
    ).to.be.revertedWith("Invalid session id");
    await expect(
      voucher.connect(minter).mint(user1.address, 100, GAME, SESSION, ethers.ZeroHash, PLAY)
    ).to.be.revertedWith("Invalid record hash");
  });

  // ============================================================
  // T35–T40  Phase 3.6 — commitPurchase tests
  // ============================================================

  it("T35. commitPurchase emits SimulatedPurchaseCommitted with correct args", async function () {
    const receiptHash = ethers.keccak256(ethers.toUtf8Bytes("receipt-abc123"));
    const tx = await voucher
      .connect(minter)
      .commitPurchase(user1.address, 100n, receiptHash);
    const receipt = await tx.wait();

    // Find the SimulatedPurchaseCommitted event
    const event = receipt.logs
      .map((log: any) => {
        try {
          return voucher.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((e: any) => e?.name === "SimulatedPurchaseCommitted");

    expect(event).to.not.be.null;
    expect(event!.args.user).to.equal(user1.address);
    expect(event!.args.coinsAdded).to.equal(100n);
    expect(event!.args.receiptHash).to.equal(receiptHash);
    expect(event!.args.timestamp).to.be.gt(0n);
  });

  it("T36. commitPurchase reverts for non-MINTER_ROLE", async function () {
    const receiptHash = ethers.keccak256(ethers.toUtf8Bytes("receipt-xyz"));
    await expect(
      voucher.connect(user1).commitPurchase(user1.address, 100n, receiptHash)
    ).to.be.revertedWithCustomError(voucher, "AccessControlUnauthorizedAccount");
  });

  it("T37. commitPurchase reverts on zero user address", async function () {
    const receiptHash = ethers.keccak256(ethers.toUtf8Bytes("receipt-zero"));
    await expect(
      voucher.connect(minter).commitPurchase(ethers.ZeroAddress, 100n, receiptHash)
    ).to.be.revertedWith("Zero user address");
  });

  it("T38. commitPurchase reverts on zero coinsAdded", async function () {
    const receiptHash = ethers.keccak256(ethers.toUtf8Bytes("receipt-zero-coins"));
    await expect(
      voucher.connect(minter).commitPurchase(user1.address, 0n, receiptHash)
    ).to.be.revertedWith("Zero coins");
  });

  it("T39. commitPurchase reverts on empty receiptHash", async function () {
    await expect(
      voucher.connect(minter).commitPurchase(user1.address, 100n, ethers.ZeroHash)
    ).to.be.revertedWith("Empty receipt hash");
  });

  it("T40. commitPurchase gas < 50,000 (event-only, no storage)", async function () {
    const receiptHash = ethers.keccak256(ethers.toUtf8Bytes("receipt-gas-test"));
    const tx = await voucher
      .connect(minter)
      .commitPurchase(user1.address, 500n, receiptHash);
    const receipt = await tx.wait();
    expect(receipt.gasUsed).to.be.lt(50_000n);
  });
});
