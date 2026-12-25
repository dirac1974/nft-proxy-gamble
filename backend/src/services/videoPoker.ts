import { randomBytes } from "crypto";
import { keccak256, toUtf8Bytes } from "ethers";
import type { Pick } from "../videopoker/engine.js";

// Seeds, and what follows from them: the shuffled deck and the numbered picks.
// The rules of the games are in videopoker/engine.ts.

export function generateServerSeed(): string {
  return randomBytes(32).toString("hex");
}

export function hashServerSeed(serverSeed: string): string {
  return keccak256(toUtf8Bytes(serverSeed));
}

export function generateClientSeed(): string {
  return randomBytes(16).toString("hex");
}

/** `size` is 53 or 54 with jokers. */
export function generateDeck(serverSeed: string, clientSeed: string, handNumber: number, size = 52): number[] {
  const deck: number[] = Array.from({ length: size }, (_, i) => i);
  let hash = keccak256(toUtf8Bytes(`${serverSeed}:${clientSeed}:${handNumber}`));

  for (let i = size - 1; i > 0; i--) {
    hash = keccak256(hash);
    const j = Number(BigInt(hash) % BigInt(i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

/** Every other random choice of a hand: one hash per label, so each can be checked on its own. */
export const picker = (serverSeed: string, clientSeed: string, handNumber: number): Pick => (label, n) =>
  Number(BigInt(keccak256(toUtf8Bytes(`${serverSeed}:${clientSeed}:${handNumber}:${label}`))) % BigInt(n));
