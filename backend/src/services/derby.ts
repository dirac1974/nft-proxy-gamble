import { createHmac } from "crypto";

// "Golden Mile Derby": six mechanical horses, odds posted before every race.
//
// Each race uses one of five fields. A field gives every horse a weight; the
// weights add up to 125 and each divides 120, so a win bet returning 120/weight
// pays back exactly 96% on every horse in every race. The finishing order is
// drawn without replacement in proportion to the weights (the Harville model),
// so the chance of any first two is known exactly. Quinella and exacta odds are
// the fair odds times 96%, rounded down to a tenth. Bets are multiples of 10
// coins, so tenths always give whole coins.
//
// Provably fair, in two parts:
//   * The race card (field and lanes) depends only on what the player can see
//     before betting: HMAC-SHA256(serverSeedHash, `${clientSeed}:${nonce}:derby-card:${i}`).
//     Choosing a client seed to get a favourite card gains nothing: every bet on
//     every card pays back 96% or slightly less.
//   * The finish depends on the secret seed:
//     HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}:derby-finish:${place}`).

export const DERBY_GAME_TYPE = "derby-6horse-1-0";
export const HORSES = 6;
export const DERBY_BET_STEP = 10;
export const DERBY_MAX_TOTAL = 1000; // coins per race
export const DERBY_MAX_BETS = 20;
export const FIELD_TOTAL = 125;
export const FIELDS: readonly (readonly number[])[] = [
  [30, 24, 24, 20, 15, 12],
  [40, 30, 24, 15, 10, 6],
  [60, 20, 20, 12, 10, 3],
  [40, 24, 20, 20, 15, 6],
  [30, 30, 24, 20, 15, 6],
];

export const DERBY_BETS = ["win", "quinella", "exacta"] as const;
export type DerbyBetType = (typeof DERBY_BETS)[number];
export interface DerbyBet {
  type: DerbyBetType;
  /** Horse numbers 1–6: one for win, two for quinella (any order) and exacta (first, second). */
  horses: number[];
  amount: number;
}

const roll = (key: string, message: string, n: number): number =>
  Number(BigInt("0x" + createHmac("sha256", key).update(message).digest("hex")) % BigInt(n));

/** Weight of horse 1..6 (index 0..5) for this race. Known before betting. */
export function raceCard(serverSeedHash: string, clientSeed: string, nonce: number): number[] {
  const at = (i: number, n: number) => roll(serverSeedHash, `${clientSeed}:${nonce}:derby-card:${i}`, n);
  const weights = [...FIELDS[at(0, FIELDS.length)]];
  for (let i = HORSES - 1; i > 0; i--) {
    const j = at(HORSES - i, i + 1);
    [weights[i], weights[j]] = [weights[j], weights[i]];
  }
  return weights;
}

/** Horse numbers in finishing order. */
export function raceFinish(serverSeed: string, clientSeed: string, nonce: number, weights: readonly number[]): number[] {
  const left = weights.map((w, i) => ({ horse: i + 1, w }));
  const order: number[] = [];
  for (let place = 0; place < HORSES; place++) {
    let r = roll(serverSeed, `${clientSeed}:${nonce}:derby-finish:${place}`, left.reduce((a, h) => a + h.w, 0));
    const k = left.findIndex((h) => (r -= h.w) < 0);
    order.push(left[k].horse);
    left.splice(k, 1);
  }
  return order;
}

/** Total return per 10 coins staked, a whole number: 47 means 4.7 times the stake. */
export function returnPer10(type: DerbyBetType, horses: readonly number[], weights: readonly number[]): number {
  const [a, b] = horses.map((h) => weights[h - 1]);
  if (type === "win") return 1200 / a;
  // P(a then b) = a/T * b/(T-a). Integer arithmetic: 10 * 0.96 / P, rounded down.
  const T = FIELD_TOTAL;
  if (type === "exacta") return Math.floor((96 * T * (T - a)) / (10 * a * b));
  return Math.floor((96 * T * (T - a) * (T - b)) / (10 * a * b * (2 * T - a - b)));
}

export class DerbyBetError extends Error {}

export function checkBet(b: DerbyBet): void {
  const need = b.type === "win" ? 1 : 2;
  if (b.horses.length !== need) throw new DerbyBetError(`${b.type} needs exactly ${need} horse(s)`);
  if (b.horses.some((h) => !Number.isInteger(h) || h < 1 || h > HORSES)) throw new DerbyBetError(`Horses are numbered 1 to ${HORSES}`);
  if (need === 2 && b.horses[0] === b.horses[1]) throw new DerbyBetError(`${b.type} needs two different horses`);
  if (!Number.isInteger(b.amount) || b.amount < DERBY_BET_STEP || b.amount % DERBY_BET_STEP !== 0) {
    throw new DerbyBetError(`Bets are multiples of ${DERBY_BET_STEP} coins`);
  }
}

export function betWins(b: DerbyBet, finish: readonly number[]): boolean {
  if (b.type === "win") return b.horses[0] === finish[0];
  if (b.type === "exacta") return b.horses[0] === finish[0] && b.horses[1] === finish[1];
  return b.horses.includes(finish[0]) && b.horses.includes(finish[1]);
}

/** Total returned for one bet, stake included. */
export function derbyBetReturn(b: DerbyBet, weights: readonly number[], finish: readonly number[]): number {
  return betWins(b, finish) ? (b.amount / DERBY_BET_STEP) * returnPer10(b.type, b.horses, weights) : 0;
}
