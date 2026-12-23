// The play record behind a voucher. Its keccak256 is written on chain at mint, so anyone can check
// that the record shown is the one the voucher was minted with.
import { keccak256, stringToBytes } from "viem";

export interface PlayRecord {
  version: number;
  voucherId: string;
  sessionId: string;
  coins: number;
  createdAt: string;
  previousRecordHash: string | null;
  period: { from: string | null; to: string };
  totals: { rounds: number; staked: number; won: number; net: number };
  purchases: { count: number; coins: number };
  games: { gameType: string; rounds: number; staked: number; won: number }[];
  rounds: {
    id: string;
    gameType: string;
    settledAt: string;
    stake: number;
    payout: number;
    serverSeedHash: string;
    clientSeed: string;
  }[];
}

/** Canonical JSON: keys sorted, no whitespace, integers only. */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isInteger(value)) throw new Error("Canonical records hold integers only");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`)
      .join(",")}}`;
  }
  throw new Error(`Unsupported value in record: ${typeof value}`);
}

export const hashCanonical = (canonical: string): `0x${string}` => keccak256(stringToBytes(canonical));

export interface RecordCheck {
  computedHash: `0x${string}`;
  /** Hash recomputed here equals the hash stored on chain. This is the one that matters. */
  matchesChain: boolean;
  /** The server's canonical string is really canonical (nothing can hide in formatting or duplicate keys). */
  isCanonical: boolean;
  ok: boolean;
}

export function checkRecord(canonical: string, chainHash: string): RecordCheck {
  const computedHash = hashCanonical(canonical);
  const matchesChain = computedHash.toLowerCase() === chainHash.toLowerCase();
  let isCanonical = false;
  try {
    isCanonical = canonicalize(JSON.parse(canonical)) === canonical;
  } catch {
    isCanonical = false;
  }
  return { computedHash, matchesChain, isCanonical, ok: matchesChain && isCanonical };
}

/** The record to display is always parsed from the hashed string, never from a separate field. */
export const parseRecord = (canonical: string): PlayRecord => JSON.parse(canonical) as PlayRecord;
