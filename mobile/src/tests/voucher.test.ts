import { canonicalize, checkRecord, hashCanonical, parseRecord, playAttributes } from "@/services/recordVerify";
import { parseTokenUri, svgForPhone, svgFromDataUri } from "@/services/voucherChain";
import { voucherDisplayStatus } from "@/components/wallet/StatusPill";
import { normalizeCompliance } from "@/services/api";

const record = {
  version: 1,
  coins: 500,
  rounds: [{ b: 2, a: 1 }],
  previousRecordHash: null,
  totals: { rounds: 3, staked: 70, won: 40, net: -30 },
  games: [
    { gameType: "derby-6horse-1-0", rounds: 1, staked: 50, won: 40 },
    { gameType: "vp:bonus-poker:8-5:hands1:c5:v1", rounds: 1, staked: 10, won: 0 },
    { gameType: "vp:jacks-or-better:9-6:carry3:c5:v1", rounds: 1, staked: 10, won: 0 },
  ],
};
// As the contract writes them.
const attributes = [
  { trait_type: "Coins", value: 500 },
  { trait_type: "Games played", value: "Video poker, Horse racing" },
  { trait_type: "Rounds played", value: 3 },
  { trait_type: "Coins staked", value: 70 },
  { trait_type: "Coins won", value: 40 },
];

describe("play record verification", () => {
  it("canonical JSON sorts keys and has no whitespace", () => {
    expect(canonicalize({ b: [1, { d: "x", c: null }], a: true })).toBe('{"a":true,"b":[1,{"c":null,"d":"x"}]}');
    expect(() => canonicalize({ a: 1.5 })).toThrow(/integers/);
  });

  it("matches keccak256 of the UTF-8 text", () => {
    // keccak256("{}")
    expect(hashCanonical("{}")).toBe("0xb48d38f93eaa084033fc5970bf96e559c33c4cdc07d889ab00b4d63f9590739d");
  });

  it("verifies an untouched record and rejects a changed one", () => {
    const canonical = canonicalize(record);
    const chain = hashCanonical(canonical);
    expect(checkRecord(canonical, chain.toUpperCase().replace("0X", "0x"), attributes).ok).toBe(true);
    const tampered = canonical.replace('"coins":500', '"coins":900');
    expect(checkRecord(tampered, chain, attributes)).toMatchObject({ ok: false, matchesChain: false });
    expect(parseRecord(canonical).coins).toBe(500);
  });

  it("rejects an NFT whose own totals differ from the record, or are missing", () => {
    const canonical = canonicalize(record);
    const chain = hashCanonical(canonical);
    const altered = attributes.map((a) => (a.trait_type === "Coins won" ? { ...a, value: 41 } : a));
    expect(checkRecord(canonical, chain, altered)).toMatchObject({ matchesChain: true, matchesMetadata: false, ok: false });
    expect(checkRecord(canonical, chain, []).ok).toBe(false);
    expect(playAttributes({ totals: { rounds: 0, staked: 0, won: 0, net: 0 }, games: [] })["Games played"]).toBe("None");
  });

  it("rejects text that is not canonical even if its hash is the one on chain", () => {
    const sneaky = '{"coins":1,"coins":500}';
    expect(checkRecord(sneaky, hashCanonical(sneaky), attributes)).toMatchObject({ matchesChain: true, isCanonical: false, ok: false });
  });
});

describe("token metadata", () => {
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
  const image = `data:image/svg+xml;base64,${b64("<svg/>")}`;

  it("reads the on-chain data URI and its SVG", () => {
    const uri = `data:application/json;base64,${b64(JSON.stringify({ name: "V", description: "Demo voucher. No monetary value.", image, attributes: [{ trait_type: "Coins", value: 500 }] }))}`;
    const m = parseTokenUri(uri)!;
    expect(m.attributes[0]!.value).toBe(500);
    expect(svgFromDataUri(m.image)).toBe("<svg/>");
  });

  it("refuses external URLs", () => {
    expect(parseTokenUri("https://example.com/1.json")).toBeNull();
    const uri = `data:application/json;base64,${b64(JSON.stringify({ name: "V", image: "https://example.com/x.svg" }))}`;
    expect(parseTokenUri(uri)!.image).toBe("");
  });
});

describe("voucher status", () => {
  it("chain status wins over the mint job", () => {
    expect(voucherDisplayStatus("MINTED")).toBe("ready");
    expect(voucherDisplayStatus("MINTED", "LIVE")).toBe("ready");
    expect(voucherDisplayStatus("MINTED", "REDEEMED")).toBe("redeemed");
    expect(voucherDisplayStatus("MINTED", "transferred")).toBe("sent");
    expect(voucherDisplayStatus("PENDING")).toBe("creating");
  });
});

describe("compliance status", () => {
  it("fails closed when the region is missing or unknown", () => {
    expect(normalizeCompliance({ identity: true, age: true, region: null }).regionLicensed).toBe(false);
    expect(normalizeCompliance({ identity: true, age: true, region: "DEMO-Q" }).regionLicensed).toBe(false);
    expect(normalizeCompliance({ identity: false, age: true, region: "DEMO-A", regionLicensed: true })).toMatchObject({
      identity: false,
      age: true,
      region: "DEMO-A",
      regionLicensed: true,
    });
  });
});

describe("the voucher picture on a phone", () => {
  it("centres every text and shows real characters", () => {
    const svg = '<svg viewBox="0 0 600 800" text-anchor="middle"><title>t</title><text x="300">DEMO &#183; NO</text><text text-anchor="end">a</text></svg>';
    expect(svgForPhone(svg)).toBe('<svg viewBox="0 0 600 800" text-anchor="middle"><title>t</title><text text-anchor="middle" x="300">DEMO \u00b7 NO</text><text text-anchor="end">a</text></svg>');
  });

  it("leaves other pictures and escaped markup alone", () => {
    for (const svg of ["<svg/>", "<svg><text>&#60;b&#62; &amp;</text></svg>"]) expect(svgForPhone(svg)).toBe(svg);
  });
});
