import { canonicalize, checkRecord, hashCanonical, parseRecord } from "@/services/recordVerify";
import { parseTokenUri, svgFromDataUri } from "@/services/voucherChain";
import { voucherDisplayStatus } from "@/components/wallet/StatusPill";
import { normalizeCompliance } from "@/services/api";

const record = { version: 1, coins: 500, rounds: [{ b: 2, a: 1 }], previousRecordHash: null };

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
    expect(checkRecord(canonical, chain.toUpperCase().replace("0X", "0x")).ok).toBe(true);
    const tampered = canonical.replace('"coins":500', '"coins":900');
    expect(checkRecord(tampered, chain)).toMatchObject({ ok: false, matchesChain: false });
    expect(parseRecord(canonical).coins).toBe(500);
  });

  it("rejects text that is not canonical even if its hash is the one on chain", () => {
    const sneaky = '{"coins":1,"coins":500}';
    expect(checkRecord(sneaky, hashCanonical(sneaky))).toMatchObject({ matchesChain: true, isCanonical: false, ok: false });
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
