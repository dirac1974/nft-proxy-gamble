import fc from "fast-check";
import { generateClientSeed, generateDeck, generateServerSeed, hashServerSeed, picker } from "../../src/services/videoPoker";

describe("generateDeck", () => {
  it("produces a complete 52-card deck", () => {
    const deck = generateDeck("seed_a", "seed_b", 0);
    expect(deck).toHaveLength(52);
    expect(new Set(deck).size).toBe(52);
    expect(Math.min(...deck)).toBe(0);
    expect(Math.max(...deck)).toBe(51);
  });

  it("is deterministic — same inputs always produce the same deck", () => {
    const a = generateDeck("serverSeed_test", "clientSeed_test", 0);
    const b = generateDeck("serverSeed_test", "clientSeed_test", 0);
    expect(a).toEqual(b);
  });

  it("produces different decks for different hand numbers", () => {
    const d0 = generateDeck("s", "c", 0);
    const d1 = generateDeck("s", "c", 1);
    expect(d0).not.toEqual(d1);
  });

  it("produces different decks for different server seeds", () => {
    const a = generateDeck("seed_A", "same_client", 0);
    const b = generateDeck("seed_B", "same_client", 0);
    expect(a).not.toEqual(b);
  });
});

describe("picker", () => {
  it("gives the same number for the same seeds and label, and stays in range", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), fc.integer({ min: 1, max: 1000 }), (server, label, n) => {
        const a = picker(server, "client", 0)(label, n);
        expect(a).toBe(picker(server, "client", 0)(label, n));
        expect(Number.isInteger(a) && a >= 0 && a < n).toBe(true);
      }),
    );
  });

  it("spreads evenly", () => {
    const count = new Array<number>(10).fill(0);
    for (let i = 0; i < 20_000; i++) count[picker("server", "client", 0)(`label${i}`, 10)]!++;
    const chi = count.reduce((a, c) => a + (c - 2000) ** 2 / 2000, 0);
    expect(chi).toBeLessThan(27.9); // 99.9% point of chi-squared with 9 degrees of freedom
  });
});

describe("generateServerSeed / hashServerSeed", () => {
  it("generateServerSeed returns 64-char hex", () => {
    const seed = generateServerSeed();
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
  });

  it("hashServerSeed returns a 0x-prefixed 66-char keccak256 hash", () => {
    const hash = hashServerSeed("test_seed");
    expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it("different seeds produce different hashes", () => {
    expect(hashServerSeed("a")).not.toBe(hashServerSeed("b"));
  });

  it("generateClientSeed returns 32-char hex (16 random bytes)", () => {
    const seed = generateClientSeed();
    expect(seed).toMatch(/^[0-9a-f]{32}$/);
  });

  it("generateClientSeed returns different values each call (RNG sanity)", () => {
    const seeds = new Set(Array.from({ length: 50 }, () => generateClientSeed()));
    expect(seeds.size).toBe(50);
  });
});

describe("property — deck determinism and completeness", () => {
  it("generateDeck is always a valid 52-card permutation", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 10 }), fc.string({ minLength: 4 }), fc.nat(100), (ss, cs, hn) => {
        const deck = generateDeck(ss, cs, hn);
        return (
          deck.length === 52 &&
          new Set(deck).size === 52 &&
          deck.every((c) => c >= 0 && c <= 51)
        );
      }),
    );
  });
});
