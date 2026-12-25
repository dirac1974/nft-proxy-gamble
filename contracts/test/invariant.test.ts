import { expect } from "chai";
import hre, { ethers } from "hardhat";
import { time, takeSnapshot, SnapshotRestorer } from "@nomicfoundation/hardhat-network-helpers";
import * as fc from "fast-check";

/**
 * Stateful property test. Random operation sequences run against the real contracts next to a plain
 * TypeScript model. After EVERY operation, successful or reverted:
 *   credit held by the voucher contract >= liabilities to live vouchers (solvency)
 * and the contract's liabilities, statuses and balances match the model exactly.
 */
const DAY = 24 * 60 * 60;
const UNITS = 10_000n;
const FLOAT_COINS = 250_000n; // small on purpose, so backing is a constraint mints actually hit
const GAME = ethers.encodeBytes32String("wallet-cashout");
const RECORD = ethers.id("record");
// 12 rounds, 340 staked, 295 won, blackjack and baccarat.
const PLAY = ethers.solidityPacked(["uint32", "uint96", "uint96", "uint32"], [12, 340, 295, 0b100010]);

type Op =
  | { t: "mint"; who: number; coins: number }
  | { t: "transfer" | "redeem"; pick: number; who: number }
  | { t: "freeze" | "void" | "unfreeze" | "quarantine"; pick: number }
  | { t: "lift" | "execWithdraw" | "cancelWithdraw" }
  | { t: "initWithdraw" | "deposit"; pct: number }
  | { t: "wait"; hours: number };

const pick = fc.nat({ max: 1_000 });
const who = fc.nat({ max: 2 });
const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 8, arbitrary: fc.record({ t: fc.constant("mint" as const), who, coins: fc.integer({ min: 90, max: 100_010 }) }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("transfer" as const), pick, who }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constant("redeem" as const), pick, who }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant("freeze" as const), pick }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant("void" as const), pick }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constantFrom("unfreeze" as const, "quarantine" as const), pick }) },
  { weight: 5, arbitrary: fc.record({ t: fc.constantFrom("execWithdraw" as const, "execWithdraw" as const, "cancelWithdraw" as const, "lift" as const) }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant("initWithdraw" as const), pct: fc.integer({ min: 1, max: 130 }) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("deposit" as const), pct: fc.integer({ min: 1, max: 40 }) }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("wait" as const), hours: fc.integer({ min: 6, max: 48 }) }) }
);

interface Token { owner: number; coins: bigint; state: "live" | "redeemed" | "voided"; frozen: boolean; quarantined: boolean }

describe("invariant: credit held is always >= liabilities", function () {
  let v: any, credit: any, vAddr: string;
  let admin: any, minter: any, guardian: any, sink: any, users: any[];
  let base: SnapshotRestorer;

  before(async function () {
    const s = await ethers.getSigners();
    [admin, minter, guardian, sink] = s;
    users = s.slice(4, 7);
    credit = await (await ethers.getContractFactory("DemoCredit")).deploy(admin.address);
    v = await (await ethers.getContractFactory("DemoPlayVoucher")).deploy(
      await credit.getAddress(), admin.address, 10_000_000, minter.address, guardian.address
    );
    vAddr = await v.getAddress();
    await credit.connect(admin).mint(vAddr, FLOAT_COINS * UNITS);
    base = await takeSnapshot();
  });

  it("holds across random mint / transfer / redeem / freeze / void / withdraw sequences", async function () {
    this.timeout(300_000);
    const ok: Record<string, number> = {};
    const reverted: Record<string, number> = {};
    let session = 0;

    const run = async (ops: Op[]) => {
      await base.restore();
      const tokens: Token[] = [];
      let held = FLOAT_COINS * UNITS;
      const paid = [0n, 0n, 0n];
      let withdrawn = 0n;
      let queued = 0n;

      const paused = async (f: () => Promise<unknown>) => {
        await v.connect(guardian).pause();
        try { await f(); } finally { await v.connect(guardian).unpause(); }
      };

      const apply = async (o: Op): Promise<void> => {
        const id = "pick" in o && tokens.length ? o.pick % tokens.length : 0;
        const tok = tokens[id];
        switch (o.t) {
          case "mint":
            await v.connect(minter).mint(users[o.who].address, o.coins, GAME, ethers.id(`i-${session++}`), RECORD, PLAY);
            tokens.push({ owner: o.who, coins: BigInt(o.coins), state: "live", frozen: false, quarantined: false });
            break;
          case "transfer": {
            const from = users[tok?.owner ?? 0];
            await v.connect(from).safeTransferFrom(from.address, users[o.who].address, id, 1, "0x");
            tok.owner = o.who;
            break;
          }
          case "redeem": {
            // Mostly the holder; sometimes a stranger, who must fail.
            const caller = o.pick % 5 === 0 ? o.who : tok?.owner ?? 0;
            await v.connect(users[caller]).redeem(id);
            expect(tok.owner).to.equal(caller);
            tok.state = "redeemed";
            held -= tok.coins * UNITS;
            paid[caller] += tok.coins * UNITS;
            break;
          }
          case "freeze":
            await paused(() => v.connect(guardian).freezeToken(id));
            tok.frozen = true;
            break;
          case "unfreeze":
            await v.connect(admin).unfreezeToken(id);
            tok.frozen = false;
            break;
          case "void": {
            const target = tokens.findIndex((t) => t.state === "live" && t.frozen);
            const vid = target < 0 ? id : target;
            await v.connect(guardian).voidToken(users[tokens[vid]?.owner ?? 0].address, vid);
            tokens[vid].state = "voided";
            tokens[vid].frozen = false;
            break;
          }
          case "quarantine":
            await paused(() => v.connect(guardian).quarantine(id));
            tokens.forEach((t, i) => (t.quarantined = i >= id));
            break;
          case "lift":
            await v.connect(admin).liftQuarantine();
            tokens.forEach((t) => (t.quarantined = false));
            break;
          case "initWithdraw": {
            const amount = ((await v.freeLiquidity()) * BigInt(o.pct)) / 100n;
            await v.connect(admin).initiateEmergencyWithdrawal(amount, sink.address);
            queued = amount;
            break;
          }
          case "execWithdraw":
            await v.connect(admin).executeEmergencyWithdrawal();
            held -= queued;
            withdrawn += queued;
            break;
          case "cancelWithdraw":
            await v.connect(guardian).cancelEmergencyWithdrawal();
            break;
          case "deposit": {
            const amount = (FLOAT_COINS * UNITS * BigInt(o.pct)) / 100n;
            await credit.connect(admin).mint(vAddr, amount);
            held += amount;
            break;
          }
          case "wait":
            await time.increase(o.hours * 3600);
        }
      };

      const verify = async (after: string) => {
        const live = tokens.reduce((sum, t) => sum + (t.state === "live" ? t.coins : 0n), 0n);
        const [balance, liabilities, free] = await Promise.all([
          credit.balanceOf(vAddr), v.totalLiabilitiesCredits(), v.freeLiquidity(),
        ]);
        expect(balance >= liabilities, `INSOLVENT after ${after}: ${balance} < ${liabilities}`).to.equal(true);
        expect(liabilities, `liabilities after ${after}`).to.equal(live * UNITS);
        expect(balance, `held after ${after}`).to.equal(held);
        expect(free, `free after ${after}`).to.equal(balance - liabilities);
      };

      await verify("setup");
      for (const o of ops) {
        try {
          await apply(o);
          ok[o.t] = (ok[o.t] ?? 0) + 1;
        } catch (e: any) {
          // Only a contract revert is an acceptable failure. Assertion errors and model bugs propagate.
          if (!/reverted/.test(e?.message ?? "")) throw e;
          reverted[o.t] = (reverted[o.t] ?? 0) + 1;
        }
        await verify(JSON.stringify(o));
      }

      const status = { redeemed: 2n, voided: 3n };
      for (const [id, t] of tokens.entries()) {
        const want = t.state !== "live" ? status[t.state] : t.frozen || t.quarantined ? 4n : 1n;
        expect(await v.statusOf(id), `status of ${id}`).to.equal(want);
        expect(await v.coinBalance(id)).to.equal(t.state === "live" ? t.coins : 0n);
        expect(await v.originalCoinAmount(id)).to.equal(t.coins);
        expect(await v.recordHashOf(id)).to.equal(RECORD);
        expect(await v.balanceOf(users[t.owner].address, id)).to.equal(t.state === "live" ? 1n : 0n);
      }
      for (const [i, u] of users.entries()) expect(await credit.balanceOf(u.address)).to.equal(paid[i]);
      expect(await credit.balanceOf(sink.address)).to.equal(withdrawn);
    };

    // endOnFailure: fail in seconds with the seed and sequence. Shrinking replays thousands of
    // transactions; drop the flag and pass the printed seed to get a minimal counterexample.
    await fc.assert(fc.asyncProperty(fc.array(op, { minLength: 20, maxLength: 60 }), run), {
      numRuns: 60,
      endOnFailure: true,
    });

    if (!(hre as any).__SOLIDITY_COVERAGE_RUNNING) {
      console.log(`      succeeded ${JSON.stringify(ok)}\n      reverted  ${JSON.stringify(reverted)}`);
    }
    // Not vacuous: every value-moving path succeeded, and the guards on them were hit too.
    for (const t of ["mint", "transfer", "redeem", "void", "initWithdraw", "execWithdraw"]) {
      expect(ok[t] ?? 0, `${t} succeeded`).to.be.greaterThan(0);
      expect(reverted[t] ?? 0, `${t} reverted`).to.be.greaterThan(0);
    }
  });
});
