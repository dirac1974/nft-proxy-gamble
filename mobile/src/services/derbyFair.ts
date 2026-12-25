import { hashServerSeed, hmacMod } from "./provablyFair";
import { paysMatch, type RoundCheck } from "./baccaratFair";

// Mirrors backend/src/services/derby.ts exactly. The race card is worked out
// from the seed fingerprint before betting; the finish from the seed after.

export const HORSES = 6;
export const DERBY_BET_STEP = 10;
export const DERBY_MAX_TOTAL = 1000;
export const DERBY_MAX_BETS = 20;
export const FIELD_TOTAL = 125;
export const FIELDS: readonly (readonly number[])[] = [
  [30, 24, 24, 20, 15, 12],
  [40, 30, 24, 15, 10, 6],
  [60, 20, 20, 12, 10, 3],
  [40, 24, 20, 20, 15, 6],
  [30, 30, 24, 20, 15, 6],
];
export type DerbyBetType = "win" | "quinella" | "exacta";
export interface DerbyBet {
  type: DerbyBetType;
  horses: number[];
  amount: number;
}

export function raceCard(serverSeedHash: string, clientSeed: string, nonce: number): number[] {
  const at = (i: number, n: number) => hmacMod(serverSeedHash, `${clientSeed}:${nonce}:derby-card:${i}`, n);
  const weights = [...FIELDS[at(0, FIELDS.length)]!];
  for (let i = HORSES - 1; i > 0; i--) {
    const j = at(HORSES - i, i + 1);
    const w = weights[i]!;
    weights[i] = weights[j]!;
    weights[j] = w;
  }
  return weights;
}

export function raceFinish(serverSeed: string, clientSeed: string, nonce: number, weights: readonly number[]): number[] {
  const left = weights.map((w, i) => ({ horse: i + 1, w }));
  const order: number[] = [];
  for (let place = 0; place < HORSES; place++) {
    let r = hmacMod(serverSeed, `${clientSeed}:${nonce}:derby-finish:${place}`, left.reduce((a, h) => a + h.w, 0));
    const k = left.findIndex((h) => (r -= h.w) < 0);
    order.push(left[k]!.horse);
    left.splice(k, 1);
  }
  return order;
}

/** Total return per 10 coins staked, a whole number: 47 means 4.7 times the stake. */
export function returnPer10(type: DerbyBetType, horses: readonly number[], weights: readonly number[]): number {
  const a = weights[horses[0]! - 1]!;
  if (type === "win") return 1200 / a;
  const b = weights[horses[1]! - 1]!;
  const T = FIELD_TOTAL;
  if (type === "exacta") return Math.floor((96 * T * (T - a)) / (10 * a * b));
  return Math.floor((96 * T * (T - a) * (T - b)) / (10 * a * b * (2 * T - a - b)));
}

export function derbyBetWins(b: DerbyBet, finish: readonly number[]): boolean {
  if (b.type === "win") return b.horses[0] === finish[0];
  if (b.type === "exacta") return b.horses[0] === finish[0] && b.horses[1] === finish[1];
  return b.horses.includes(finish[0]!) && b.horses.includes(finish[1]!);
}

export const derbyReturn = (b: DerbyBet, weights: readonly number[], finish: readonly number[]): number =>
  derbyBetWins(b, finish) ? (b.amount / DERBY_BET_STEP) * returnPer10(b.type, b.horses, weights) : 0;

/** `shown` is the race card the player bet on. */
export function verifyDerby(
  r: { weights: number[]; finish: number[]; serverSeed: string; serverSeedHash: string; clientSeed: string; nonce: number; totalReturn: number; results: readonly { payout: number }[] },
  bets: readonly DerbyBet[],
  shown: readonly number[],
): RoundCheck {
  const weights = raceCard(r.serverSeedHash, r.clientSeed, r.nonce);
  const finish = raceFinish(r.serverSeed, r.clientSeed, r.nonce, weights);
  return {
    seedHashMatches: hashServerSeed(r.serverSeed) === r.serverSeedHash,
    outcomeMatches: weights.join() === r.weights.join() && weights.join() === shown.join() && finish.join() === r.finish.join(),
    payoutMatches: paysMatch(bets.map((b) => derbyReturn(b, weights, finish)), r),
  };
}
