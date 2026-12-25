import { describe, it, expect } from "@jest/globals";
import { generateDeck, hashServerSeed } from "@/services/provablyFair";

const SERVER_SEED = "a".repeat(64);  // deterministic test seed
const CLIENT_SEED = "b".repeat(32);
const HAND_NUMBER = 0;

describe("hashServerSeed", () => {
  it("returns deterministic keccak256 hash", () => {
    const h1 = hashServerSeed(SERVER_SEED);
    const h2 = hashServerSeed(SERVER_SEED);
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^0x[a-f0-9]{64}$/);
  });

  it("different seeds produce different hashes", () => {
    expect(hashServerSeed(SERVER_SEED)).not.toBe(hashServerSeed("b".repeat(64)));
  });
});

describe("generateDeck", () => {
  it("adds the jokers when asked", () => {
    expect([...generateDeck(SERVER_SEED, CLIENT_SEED, 0, 54)].sort((a, b) => a - b)).toEqual(Array.from({ length: 54 }, (_, i) => i));
  });

  it("produces exactly 52 unique cards", () => {
    const deck = generateDeck(SERVER_SEED, CLIENT_SEED, HAND_NUMBER);
    expect(deck).toHaveLength(52);
    const unique = new Set(deck);
    expect(unique.size).toBe(52);
  });

  it("deck contains cards 0–51", () => {
    const deck = generateDeck(SERVER_SEED, CLIENT_SEED, HAND_NUMBER);
    for (let i = 0; i < 52; i++) {
      expect(deck).toContain(i);
    }
  });

  it("different seeds produce different decks", () => {
    const d1 = generateDeck(SERVER_SEED, CLIENT_SEED, 0);
    const d2 = generateDeck(SERVER_SEED, CLIENT_SEED, 1);
    expect(d1.slice(0, 5)).not.toEqual(d2.slice(0, 5));
  });

  it("deck is deterministic for same inputs", () => {
    const d1 = generateDeck(SERVER_SEED, CLIENT_SEED, HAND_NUMBER);
    const d2 = generateDeck(SERVER_SEED, CLIENT_SEED, HAND_NUMBER);
    expect(d1).toEqual(d2);
  });
});
