import { keccak256, toBytes, type Hex } from "viem";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

const toUtf8Bytes = (s: string) => toBytes(s);

// Client-side reimplementation of the deck shuffle algorithm.
// Matches backend/src/services/videoPoker.ts:generateDeck exactly.
// Used to let players independently verify their hand was dealt honestly.

/** `size` is 53 or 54 with jokers. */
export function generateDeck(serverSeed: string, clientSeed: string, handNumber: number, size = 52): number[] {
  const deck: number[] = Array.from({ length: size }, (_, i) => i);
  let hash = keccak256(toUtf8Bytes(`${serverSeed}:${clientSeed}:${handNumber}`));

  for (let i = size - 1; i > 0; i--) {
    hash = keccak256(hash as Hex);
    const j = Number(BigInt(hash) % BigInt(i + 1));
    const tmp = deck[i];
    deck[i] = deck[j]!;
    deck[j] = tmp!;
  }
  return deck;
}

// Matches backend hashServerSeed
export function hashServerSeed(serverSeed: string): string {
  return keccak256(toUtf8Bytes(serverSeed));
}

// ---------------------------------------------------------------------------
// Roulette provably-fair verification.
// Mirrors backend/src/services/roulette.ts:spinNumber exactly:
//   winningNumber = HMAC_SHA256(serverSeed, `${clientSeed}:${nonce}`) mod 37
// ---------------------------------------------------------------------------

/** HMAC-SHA256(key, message) as a whole number, modulo n. */
export function hmacMod(key: string, message: string, n: number): number {
  return Number(BigInt("0x" + bytesToHex(hmac(sha256, utf8ToBytes(key), utf8ToBytes(message)))) % BigInt(n));
}

export function rouletteSpinNumber(serverSeed: string, clientSeed: string, nonce: number): number {
  return hmacMod(serverSeed, `${clientSeed}:${nonce}`, 37);
}

export interface RouletteVerificationResult {
  seedHashMatches: boolean;
  numberMatches: boolean;
  expectedNumber: number;
}

// Verify a completed spin:
// 1. serverSeedHash (committed before the spin) matches keccak256(serverSeed).
// 2. The winning number recomputes from serverSeed + clientSeed + nonce.
export function verifyRouletteSpin(
  serverSeed: string,
  serverSeedHash: string,
  clientSeed: string,
  nonce: number,
  winningNumber: number,
): RouletteVerificationResult {
  const seedHashMatches = hashServerSeed(serverSeed) === serverSeedHash;
  const expectedNumber = rouletteSpinNumber(serverSeed, clientSeed, nonce);
  return {
    seedHashMatches,
    numberMatches: expectedNumber === winningNumber,
    expectedNumber,
  };
}

// ---------------------------------------------------------------------------
// Blackjack provably-fair verification.
// Mirrors backend/src/services/blackjack.ts:generateShoe exactly — a multi-deck
// shoe Fisher-Y2ates-shuffled by a keccak256 chain seeded by
//   `${serverSeed}:${clientSeed}:blackjack:0`
// After the round settles the server reveals serverSeed, letting the player
// reproduce the whole shoe and confirm every card they were dealt.
// ---------------------------------------------------------------------------

export function generateShoe(serverSeed: string, clientSeed: string, numDecks: number): number[] {
  const size = numDecks * 52;
  const shoe: number[] = Array.from({ length: size }, (_, i) => i % 52);
  let hash = keccak256(toUtf8Bytes(`${serverSeed}:${clientSeed}:blackjack:0`));
  for (let i = size - 1; i > 0; i--) {
    hash = keccak256(hash as Hex);
    const j = Number(BigInt(hash) % BigInt(i + 1));
    const tmp = shoe[i];
    shoe[i] = shoe[j]!;
    shoe[j] = tmp!;
  }
  return shoe;
}

export interface BlackjackVerificationResult {
  seedHashMatches: boolean;
  cardsMatch: boolean; // dealt player + dealer cards match the reproduced shoe order
}

// Verify a settled blackjack round:
// 1. serverSeedHash (committed before the deal) matches keccak256(serverSeed).
// 2. The opening cards match the reproduced shoe: player=[shoe0,shoe2],
//    dealer=[shoe1,shoe3]. (Subsequent draws follow the same shoe order; the
//    caller can extend this check with the full dealt sequence if desired.)
export function verifyBlackjackDeal(
  serverSeed: string,
  serverSeedHash: string,
  clientSeed: string,
  numDecks: number,
  playerOpening: number[],
  dealerOpening: number[],
): BlackjackVerificationResult {
  const seedHashMatches = hashServerSeed(serverSeed) === serverSeedHash;
  const shoe = generateShoe(serverSeed, clientSeed, numDecks);
  const cardsMatch =
    playerOpening.length >= 2 &&
    dealerOpening.length >= 2 &&
    playerOpening[0] === shoe[0] &&
    playerOpening[1] === shoe[2] &&
    dealerOpening[0] === shoe[1] &&
    dealerOpening[1] === shoe[3];
  return { seedHashMatches, cardsMatch };
}
