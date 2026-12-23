import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { DOMParser } from "@xmldom/xmldom";
import * as fc from "fast-check";

const DAY = 24 * 60 * 60;
const RECORD = ethers.id('{"version":1}');
// 12 rounds, 340 staked, 295 won, blackjack and baccarat.
const PLAY = ethers.solidityPacked(["uint32", "uint96", "uint96", "uint32"], [12, 340, 295, 0b100010]);
const GAME = ethers.encodeBytes32String("wallet-cashout");

function decode(uri: string, mime: string): string {
  const prefix = `data:${mime};base64,`;
  expect(uri.startsWith(prefix), `prefix ${prefix}`).to.equal(true);
  const b64 = uri.slice(prefix.length);
  const buf = Buffer.from(b64, "base64");
  expect(buf.toString("base64")).to.equal(b64); // strict, padded base64
  return buf.toString("latin1");
}

/** Strict decode: valid JSON, well-formed SVG, pure ASCII, nothing external or active. */
function parse(uri: string) {
  const text = decode(uri, "application/json");
  expect(text).to.match(/^[\x20-\x7e]*$/);
  const json = JSON.parse(text);
  expect(Object.keys(json)).to.deep.equal(["name", "description", "image", "attributes"]);
  const svg = decode(json.image, "image/svg+xml");
  expect(svg).to.match(/^[\x20-\x7e]*$/);
  const doc = new DOMParser({
    onError: (level: string, msg: string) => { throw new Error(`${level}: ${msg}`); },
  } as any).parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement!;
  expect(root.tagName).to.equal("svg");
  expect(root.namespaceURI).to.equal("http://www.w3.org/2000/svg");
  const withoutNamespace = (text + svg).replace("http://www.w3.org/2000/svg", "");
  expect(withoutNamespace).to.not.match(/https?:|href|<script|<image|<foreignObject|\son\w+=/i);
  const attrs = Object.fromEntries(json.attributes.map((a: any) => [a.trait_type, a.value]));
  expect(json.attributes).to.have.length(10);
  return { json, svg, attrs, texts: Array.from(root.getElementsByTagName("text")).map((t) => t.textContent) };
}

describe("on-chain audit data and metadata", function () {
  let v: any, credit: any, admin: any, minter: any, guardian: any, user: any, other: any;
  let n = 0;

  const mint = async (coins: number, game = GAME, record = RECORD, play = PLAY): Promise<bigint> => {
    const id = await v.nextTokenId();
    await v.connect(minter).mint(user.address, coins, game, ethers.id(`m-${n++}`), record, play);
    return id;
  };
  const freeze = async (id: bigint) => {
    await v.connect(guardian).pause();
    await v.connect(guardian).freezeToken(id);
    await v.connect(guardian).unpause();
  };

  beforeEach(async function () {
    [admin, minter, guardian, user, other] = await ethers.getSigners();
    credit = await (await ethers.getContractFactory("DemoCredit")).deploy(admin.address);
    v = await (await ethers.getContractFactory("DemoPlayVoucher")).deploy(
      await credit.getAddress(), admin.address, 10_000_000, minter.address, guardian.address
    );
    await credit.mint(await v.getAddress(), ethers.parseUnits("100000", 6));
  });

  it("DemoCredit: valueless ERC-20, 6 decimals, owner-only mint", async function () {
    expect(await credit.name()).to.equal("Demo Credit (no value)");
    expect(await credit.symbol()).to.equal("DEMO");
    expect(await credit.decimals()).to.equal(6n);
    await expect(credit.connect(user).mint(user.address, 1))
      .to.be.revertedWithCustomError(credit, "OwnableUnauthorizedAccount").withArgs(user.address);
  });

  it("recordHash: stored per token, unchanged by transfer, redeem and void", async function () {
    const r2 = ethers.id("another record");
    const a = await mint(500);
    const b = await mint(700, GAME, r2);
    await v.connect(user).safeTransferFrom(user.address, other.address, a, 1, "0x");
    await v.connect(other).redeem(a);
    await freeze(b);
    await time.increase(DAY);
    await v.connect(guardian).voidToken(user.address, b);
    expect(await v.recordHashOf(a)).to.equal(RECORD);
    expect(await v.recordHashOf(b)).to.equal(r2);
    expect(await v.recordHashOf(99)).to.equal(ethers.ZeroHash);
  });

  it("play totals: stored once, survive redemption, zero when nothing was played", async function () {
    const played = await mint(500);
    const idle = await mint(500, GAME, RECORD, ethers.ZeroHash);
    await v.connect(user).redeem(played);
    expect(await v.playSummaryOf(played)).to.equal(PLAY);
    expect(await v.playSummaryOf(idle)).to.equal(ethers.ZeroHash);
    expect(parse(await v.uri(played)).attrs["Coins staked"]).to.equal(340);
    expect(parse(await v.uri(idle)).attrs).to.include({ "Games played": "None", "Rounds played": 0, "Coins won": 0 });
    const r = await ethers.getContractAt("VoucherRenderer", await v.renderer());
    expect(await r.gameNames(0b1111111)).to.equal("Video poker, Blackjack, Roulette, Keno, Slot, Baccarat, Horse racing");
    expect(await r.gameNames(1 << 7)).to.equal("Other");
  });

  it("statusOf: every state and transition", async function () {
    expect(await v.statusOf(0)).to.equal(0n);
    const a = await mint(500);
    const b = await mint(500);
    expect(await v.statusOf(a)).to.equal(1n);
    await freeze(a);
    expect(await v.statusOf(a)).to.equal(4n);
    await v.connect(admin).unfreezeToken(a);
    expect(await v.statusOf(a)).to.equal(1n);

    // Quarantine reads as frozen, but never hides that a voucher is already closed.
    await v.connect(user).redeem(a);
    await v.connect(guardian).pause();
    await v.connect(guardian).quarantine(a);
    expect(await v.statusOf(a)).to.equal(2n);
    expect(await v.statusOf(b)).to.equal(4n);
    await v.connect(admin).liftQuarantine();
    expect(await v.statusOf(b)).to.equal(1n);

    await v.connect(guardian).freezeToken(b);
    await time.increase(DAY);
    await v.connect(guardian).voidToken(user.address, b);
    expect(await v.statusOf(b)).to.equal(3n);
  });

  it("closed vouchers keep audit data, hold no value and cannot be reopened", async function () {
    const redeemed = await mint(500);
    const voided = await mint(700);
    const minted = [await v.mintedTimestamp(redeemed), await v.mintedTimestamp(voided)];
    await v.connect(user).redeem(redeemed);
    await freeze(voided);
    await time.increase(DAY);
    await v.connect(guardian).voidToken(user.address, voided);

    for (const [i, id, coins] of [[0, redeemed, 500n], [1, voided, 700n]] as const) {
      expect(await v.coinBalance(id)).to.equal(0n);
      expect(await v.originalCoinAmount(id)).to.equal(coins);
      expect(await v.gameType(id)).to.equal(GAME);
      expect(await v.mintedTimestamp(id)).to.equal(minted[i]);
      await expect(v.connect(user).redeem(id)).to.be.revertedWith("Not owner or already redeemed");
      await expect(v.connect(admin).unfreezeToken(id)).to.be.revertedWithCustomError(v, "TokenNotFrozen");
      await expect(v.connect(guardian).voidToken(user.address, id)).to.be.revertedWithCustomError(v, "TokenNotFrozen");
    }
    await v.connect(guardian).pause();
    for (const id of [redeemed, voided]) {
      await expect(v.connect(guardian).freezeToken(id)).to.be.revertedWithCustomError(v, "InvalidToken");
    }
    expect(await v.outstandingCoins()).to.equal(0n);
  });

  it("zero-value transfers cannot fake a TransferSingle for someone else's voucher", async function () {
    const id = await mint(500);
    await expect(v.connect(other).safeTransferFrom(other.address, admin.address, id, 0, "0x"))
      .to.be.revertedWithCustomError(v, "ZeroValueTransfer");
    await expect(v.connect(user).safeBatchTransferFrom(user.address, other.address, [id], [], "0x"))
      .to.be.revertedWithCustomError(v, "ERC1155InvalidArrayLength");
  });

  it("uri: valid JSON and SVG with truthful content in all four states", async function () {
    const [live, redeemed, voided, frozen] = [await mint(1234), await mint(100), await mint(100_000), await mint(305)];
    await v.connect(user).redeem(redeemed);
    await freeze(voided);
    await time.increase(DAY);
    await v.connect(guardian).voidToken(user.address, voided);
    await freeze(frozen);

    for (const [id, coins, value, status] of [
      [live, 1234, "12.34 DEMO", "Live"],
      [redeemed, 100, "1.00 DEMO", "Redeemed"],
      [voided, 100_000, "1000.00 DEMO", "Voided"],
      [frozen, 305, "3.05 DEMO", "Frozen"],
    ] as const) {
      const { json, attrs, texts } = parse(await v.uri(id));
      const minted = new Date(Number(await v.mintedTimestamp(id)) * 1000).toISOString().replace(".000", "");
      expect(json.name).to.equal(`Demo Play Voucher #${id}`);
      expect(json.description).to.contain("Demo voucher. No monetary value.").and.contain("gambling licence");
      expect(attrs).to.deep.equal({
        Coins: coins, "Demo credit value": value, Game: "wallet-cashout", "Games played": "Blackjack, Baccarat",
        "Rounds played": 12, "Coins staked": 340, "Coins won": 295, Status: status, Minted: minted, "Record hash": RECORD,
      });
      expect(texts).to.include.members([
        "DEMO \u00b7 NO REAL MONEY", String(coins), value, status, "wallet-cashout", minted, RECORD,
        "Blackjack, Baccarat", "Rounds 12 \u00b7 staked 340 \u00b7 won 295",
      ]);
    }
  });

  it("uri: hostile gameType cannot inject into JSON or SVG", async function () {
    for (const [evil, shown] of [
      ['"}],"x":"</text><script>', "?????x?????text??script?"],
      ["a&b;\\u0022'\n<g/onload=x>", "a?b??u0022???g?onload?x?"],
      ["\u00e9\u202e", "?????"],
    ]) {
      const raw = ethers.zeroPadBytes(ethers.toUtf8Bytes(evil), 32);
      const { attrs, texts } = parse(await v.uri(await mint(100, raw)));
      expect(attrs.Game).to.equal(shown);
      expect(texts).to.include(shown);
      expect(await v.gameType((await v.nextTokenId()) - 1n)).to.equal(raw); // raw bytes stay available
    }
  });

  it("property: any 32 bytes of gameType and recordHash render to valid metadata", async function () {
    this.timeout(300_000); // instrumented (coverage) runs are about 10x slower
    const renderer = await ethers.getContractAt("VoucherRenderer", await v.renderer());
    const bytes32 = fc.uint8Array({ minLength: 32, maxLength: 32 }).map((b) => ethers.hexlify(b));
    await fc.assert(
      fc.asyncProperty(
        bytes32, bytes32, bytes32, fc.integer({ min: 100, max: 100_000 }), fc.integer({ min: 0, max: 2 ** 40 - 1 }),
        fc.integer({ min: 1, max: 4 }),
        async (gameType, recordHash, play, coins, mintedAt, status) => {
          const { attrs } = parse(await renderer.tokenURI({
            tokenId: 7, coins, creditCents: coins, mintedAt, gameType, recordHash, play, status,
          }));
          const expected = Buffer.from(ethers.getBytes(gameType)).toString("latin1")
            .replace(/\0+$/, "").replace(/[^A-Za-z0-9 ._-]/g, "?");
          expect(attrs.Game).to.equal(expected);
          expect(attrs["Record hash"]).to.equal(recordHash);
          expect(attrs.Coins).to.equal(coins);
          expect(attrs["Rounds played"]).to.equal(parseInt(play.slice(2, 10), 16));
          expect(await renderer.unpackPlay(play)).to.deep.equal([[2, 10], [10, 34], [34, 58], [58, 66]].map(([a, b]) => BigInt("0x" + play.slice(a, b))));
        }
      ),
      { numRuns: 200 }
    );
  });

  it("property: isoDate matches JavaScript for four-digit years, including leap days", async function () {
    this.timeout(300_000);
    const renderer = await ethers.getContractAt("VoucherRenderer", await v.renderer());
    const same = async (ts: number) => {
      expect(await renderer.isoDate(ts)).to.equal(new Date(ts * 1000).toISOString().replace(".000", ""));
    };
    for (const d of ["1970-01-01T00:00:00Z", "2000-02-29T23:59:59Z", "2024-02-29T12:00:00Z", "2027-01-01T00:00:00Z", "2100-02-28T23:59:59Z", "2100-03-01T00:00:00Z"]) {
      await same(Date.parse(d) / 1000);
    }
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 253402300799 }), same), { numRuns: 300 });
  });
});
