import type { Prisma } from "@prisma/client";
import { keccak256, solidityPacked, toUtf8Bytes } from "ethers";
import { prisma } from "../db/client.js";
import { AppError } from "../middleware/errorHandler.js";

// The play record: a transparent account of what a cash-out voucher represents.
// It lists every round the player finished and every coin pack bought since their
// previous voucher. Its hash is stored on-chain when the voucher is minted, so
// anyone can check that the record shown is the one the voucher was minted with.
//
// How periods stay free of gaps and overlaps:
//   * A SettledRound row is written in the transaction that settles the round.
//   * Settlement, purchase and cash-out all lock the User row first, so for one
//     user they happen strictly one after another.
//   * A cash-out claims every unclaimed row (voucherId IS NULL). A round is
//     therefore in exactly one record, whatever the clock does.
//   * Periods are half-open, [from, to). `to` is later than everything claimed,
//     and lockLedger never hands out a time before it, so the timestamps agree
//     with the claims.
// A round still being played at cash-out belongs to the next record, where it
// appears once with its full stake and payout.

type Tx = Prisma.TransactionClient;

export interface PlayRecord {
  version: 1;
  voucherId: string;
  sessionId: string;
  coins: number;
  createdAt: string;
  previousRecordHash: string | null; // null for the first voucher
  period: { from: string; to: string };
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
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error(`canonicalJson: not an integer: ${value}`);
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
      .join(",")}}`;
  }
  throw new Error(`canonicalJson: unsupported value (${typeof value})`);
}

export function hashRecord(canonical: string): string {
  return keccak256(toUtf8Bytes(canonical));
}

// Which game a gameType belongs to, as the bit the voucher contract names it by
// (contracts/src/VoucherRenderer.sol gameNames). Append only.
const GAME_BITS: [RegExp, number][] = [
  [/^(jacks-or-better|bonus-poker|deuces-wild)/, 0],
  [/^blackjack/, 1],
  [/^roulette/, 2],
  [/^keno/, 3],
  [/^slots/, 4],
  [/^baccarat/, 5],
  [/^derby/, 6],
];
const OTHER_GAME_BIT = 31;
export const gameBit = (gameType: string): number => GAME_BITS.find(([re]) => re.test(gameType))?.[1] ?? OTHER_GAME_BIT;

/** The record's totals in one word, as the voucher contract stores and shows them (VoucherRenderer.unpackPlay). */
export function packPlaySummary(record: Pick<PlayRecord, "totals" | "games">): string {
  const games = record.games.reduce((mask, g) => (mask | (1 << gameBit(g.gameType))) >>> 0, 0);
  return solidityPacked(["uint32", "uint96", "uint96", "uint32"], [record.totals.rounds, record.totals.staked, record.totals.won, games]);
}

/**
 * Lock the user's ledger for the rest of the transaction and return the time to
 * stamp on whatever is written. Must be the first statement of any transaction
 * that moves coins: it orders those transactions, and taking the User row before
 * any GameSession row means they cannot deadlock.
 */
export async function lockLedger(tx: Tx, userId: string): Promise<Date> {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
  const u = await tx.user.findUnique({ where: { id: userId }, select: { lastRecordAt: true } });
  if (!u) throw new AppError(404, "User not found");
  return new Date(Math.max(Date.now(), u.lastRecordAt?.getTime() ?? 0));
}

/** Write the finished round. `settledAt` must come from lockLedger in the same transaction. */
export async function recordSettledRound(
  tx: Tx,
  session: { id: string; userId: string; gameType: string; serverSeedHash: string; clientSeed: string },
  result: { stake: number; payout: number; settledAt: Date },
): Promise<void> {
  await tx.settledRound.create({
    data: {
      sessionId: session.id,
      userId: session.userId,
      gameType: session.gameType,
      serverSeedHash: session.serverSeedHash,
      clientSeed: session.clientSeed,
      ...result,
    },
  });
}

/** Claim everything since the previous voucher and store its record. Needs the ledger lock. */
export async function createPlayRecord(
  tx: Tx,
  v: { userId: string; voucherId: string; sessionId: string; coins: number; now: Date },
): Promise<{ recordHash: string; createdAt: Date }> {
  const { userId, voucherId } = v;
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true, lastRecordAt: true } });
  const previous = await tx.voucherRecord.findFirst({
    where: { voucher: { userId }, voucherId: { not: voucherId } },
    orderBy: { createdAt: "desc" },
    select: { recordHash: true },
  });

  const unclaimed = { userId, voucherId: null };
  const rounds = await tx.settledRound.findMany({ where: unclaimed, orderBy: [{ settledAt: "asc" }, { sessionId: "asc" }] });
  const purchases = await tx.simulatedPurchase.findMany({ where: unclaimed, select: { coinsGranted: true, createdAt: true } });
  await tx.settledRound.updateMany({ where: unclaimed, data: { voucherId } });
  await tx.simulatedPurchase.updateMany({ where: unclaimed, data: { voucherId } });

  const from = user.lastRecordAt ?? user.createdAt;
  const latest = Math.max(from.getTime(), ...rounds.slice(-1).map((r) => r.settledAt.getTime()), ...purchases.map((p) => p.createdAt.getTime()));
  const to = new Date(Math.max(v.now.getTime(), latest + 1));

  const games = new Map<string, PlayRecord["games"][number]>();
  const totals = { rounds: rounds.length, staked: 0, won: 0, net: 0 };
  for (const r of rounds) {
    const g = games.get(r.gameType) ?? { gameType: r.gameType, rounds: 0, staked: 0, won: 0 };
    g.rounds++;
    g.staked += r.stake;
    g.won += r.payout;
    games.set(r.gameType, g);
    totals.staked += r.stake;
    totals.won += r.payout;
  }
  totals.net = totals.won - totals.staked;

  await assertMatchesLedger(tx, voucherId, totals);

  const record: PlayRecord = {
    version: 1,
    voucherId,
    sessionId: v.sessionId,
    coins: v.coins,
    createdAt: to.toISOString(),
    previousRecordHash: previous?.recordHash ?? null,
    period: { from: from.toISOString(), to: to.toISOString() },
    totals,
    purchases: { count: purchases.length, coins: purchases.reduce((a, p) => a + p.coinsGranted, 0) },
    games: [...games.values()].sort((a, b) => (a.gameType < b.gameType ? -1 : 1)),
    rounds: rounds.map((r) => ({
      id: r.sessionId,
      gameType: r.gameType,
      settledAt: r.settledAt.toISOString(),
      stake: r.stake,
      payout: r.payout,
      serverSeedHash: r.serverSeedHash,
      clientSeed: r.clientSeed,
    })),
  };
  const canonical = canonicalJson(record);
  const recordHash = hashRecord(canonical);
  await tx.voucherRecord.create({
    data: { voucherId, recordHash, previousRecordHash: record.previousRecordHash, canonical, createdAt: to },
  });
  await tx.user.update({ where: { id: userId }, data: { lastRecordAt: to } });
  return { recordHash, createdAt: to };
}

// The record is built from SettledRound; the coins moved through Transaction.
// Refuse the cash-out rather than sign off a record the ledger contradicts.
async function assertMatchesLedger(tx: Tx, voucherId: string, totals: { staked: number; won: number }): Promise<void> {
  const sums = await tx.transaction.groupBy({
    by: ["type"],
    where: { session: { settledRound: { voucherId } }, type: { in: ["GAME_LOSS", "GAME_WIN"] } },
    _sum: { coinDelta: true },
  });
  const sum = (type: string) => sums.find((s) => s.type === type)?._sum.coinDelta ?? 0;
  if (-sum("GAME_LOSS") !== totals.staked || sum("GAME_WIN") !== totals.won) {
    console.error("[ALERT][record] play record does not match the ledger", { voucherId, totals, ledger: sums });
    throw new AppError(500, "The play record could not be reconciled, so nothing was cashed out.", { code: "RECORD_MISMATCH" });
  }
}

export interface PublicRecord {
  record: PlayRecord;
  recordHash: string;
  canonical: string;
}

/** Parse the stored record, checking that it still hashes to the stored value. */
export function toPublicRecord(row: { voucherId: string; canonical: string; recordHash: string }): PublicRecord {
  if (hashRecord(row.canonical) !== row.recordHash) {
    console.error("[ALERT][record] stored record does not match its hash", { voucherId: row.voucherId });
    throw new AppError(500, "The stored record no longer matches its hash.", { code: "RECORD_CORRUPT" });
  }
  return { record: JSON.parse(row.canonical) as PlayRecord, recordHash: row.recordHash, canonical: row.canonical };
}

/** Database-level write-once rule for VoucherRecord. Idempotent; run at startup. */
export async function installRecordGuard(): Promise<void> {
  await prisma.$transaction([
    prisma.$executeRaw`
      CREATE OR REPLACE FUNCTION voucher_record_is_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'VoucherRecord rows are write-once'; END $$`,
    prisma.$executeRaw`
      CREATE OR REPLACE TRIGGER voucher_record_immutable BEFORE UPDATE OR DELETE ON "VoucherRecord"
      FOR EACH ROW EXECUTE FUNCTION voucher_record_is_immutable()`,
  ]);
}
