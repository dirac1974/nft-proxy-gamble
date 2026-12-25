import type { TestPlayer } from "../integration/setup";

// Plays complete rounds through the public API and reports what the API said the
// round cost and returned, so a test can compare that with the ledger and record.

export interface Played {
  sessionId: string;
  gameType: string;
  serverSeedHash: string;
  clientSeed: string;
  serverSeed: string;
  stake: number;
  payout: number;
}

export type Rng = () => number;

/** Small deterministic generator, so a failing run can be repeated from its seed. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

async function ok(req: PromiseLike<{ status: number; body: any }>): Promise<any> {
  const res = await req;
  if (res.status >= 300) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

async function videoPoker(p: TestPlayer, r: Rng, bet: { game: string; mode?: string; lines?: number }): Promise<Played> {
  const coins = bet.mode ? 5 : 1 + Math.floor(r() * 5);
  const s = await ok(p.post("/game/start-session", { coins, ...bet }));
  await ok(p.post("/game/deal", { sessionId: s.sessionId }));
  const d = await ok(p.post("/game/draw", { sessionId: s.sessionId, holds: Array.from({ length: 5 }, () => r() < 0.5) }));
  return { ...s, serverSeed: d.serverSeed, payout: d.payout };
}

async function blackjack(p: TestPlayer, r: Rng): Promise<Played> {
  const s = await ok(p.post("/blackjack/start-session"));
  let st = await ok(p.post("/blackjack/deal", { sessionId: s.sessionId, bet: 10 * (1 + Math.floor(r() * 3)) }));
  while (st.phase !== "settled") {
    st =
      st.phase === "insurance"
        ? await ok(p.post("/blackjack/insurance", { sessionId: s.sessionId, take: r() < 0.5 }))
        : await ok(p.post("/blackjack/action", { sessionId: s.sessionId, action: pick(r, st.legalActions as string[]) }));
  }
  return { ...s, serverSeed: st.serverSeed, stake: st.totalWagered, payout: st.totalReturn };
}

async function roulette(p: TestPlayer, r: Rng): Promise<Played> {
  const bets = [
    { type: pick(r, ["red", "black", "odd", "even"]), amount: 5 + Math.floor(r() * 10) },
    { type: "straight", numbers: [Math.floor(r() * 37)], amount: 1 + Math.floor(r() * 3) },
  ];
  const s = await ok(p.post("/roulette/start-session"));
  const d = await ok(p.post("/roulette/spin", { sessionId: s.sessionId, bets }));
  return { ...s, serverSeed: d.serverSeed, stake: bets[0].amount + bets[1].amount, payout: d.totalReturn };
}

async function keno(p: TestPlayer, r: Rng, mode: "single" | "quad"): Promise<Played> {
  const cards = Array.from({ length: mode === "single" ? 1 : 4 }, () => {
    const spots = new Set<number>();
    const n = 1 + Math.floor(r() * 10);
    while (spots.size < n) spots.add(1 + Math.floor(r() * 80));
    return { spots: [...spots], bet: 10 };
  });
  const s = await ok(p.post("/keno/start-session", { mode }));
  const d = await ok(p.post("/keno/play", { sessionId: s.sessionId, cards }));
  return { ...s, serverSeed: d.serverSeed, stake: 10 * cards.length, payout: d.totalReturn };
}

async function slots(p: TestPlayer, r: Rng): Promise<Played> {
  const s = await ok(p.post("/slots/start-session"));
  let d = await ok(p.post("/slots/spin", { sessionId: s.sessionId, betLevel: pick(r, [1, 2]) }));
  const stake = d.totalWagered as number;
  if (d.serverSeed === undefined) d = await ok(p.post("/slots/feature", { sessionId: s.sessionId, option: pick(r, ["jade", "ruby", "gold", "imperial"]) }));
  return { ...s, serverSeed: d.serverSeed, stake, payout: d.totalReturn };
}

async function baccarat(p: TestPlayer, r: Rng): Promise<Played> {
  const bets = [
    { type: pick(r, ["player", "banker"]), amount: 5 + Math.floor(r() * 20) },
    { type: pick(r, ["tie", "playerPair", "bankerPair"]), amount: 1 + Math.floor(r() * 3) },
  ];
  const s = await ok(p.post("/baccarat/start-session"));
  const d = await ok(p.post("/baccarat/play", { sessionId: s.sessionId, bets }));
  return { ...s, serverSeed: d.serverSeed, stake: bets[0].amount + bets[1].amount, payout: d.totalReturn };
}

async function derby(p: TestPlayer, r: Rng): Promise<Played> {
  const a = 1 + Math.floor(r() * 6);
  const b = (a % 6) + 1;
  const bets = [
    { type: "win", horses: [a], amount: 10 },
    { type: pick(r, ["quinella", "exacta"]), horses: [a, b], amount: 10 * (1 + Math.floor(r() * 2)) },
  ];
  const s = await ok(p.post("/derby/start-session"));
  const d = await ok(p.post("/derby/play", { sessionId: s.sessionId, bets }));
  return { ...s, serverSeed: d.serverSeed, stake: bets[0].amount + bets[1].amount, payout: d.totalReturn };
}

/** Every game the API offers, including every way to play video poker and quad keno. */
export const GAMES: Record<string, (p: TestPlayer, r: Rng) => Promise<Played>> = {
  "jacks-or-better": (p, r) => videoPoker(p, r, { game: "jacks-or-better" }),
  "deuces-wild": (p, r) => videoPoker(p, r, { game: "deuces-wild", lines: 3 }),
  "double-joker": (p, r) => videoPoker(p, r, { game: "double-joker", mode: "reel", lines: 9 }),
  "poker-times": (p, r) => videoPoker(p, r, { game: "bonus-poker", mode: "times", lines: 3 }),
  "poker-carry": (p, r) => videoPoker(p, r, { game: "jacks-or-better", mode: "carry", lines: 3 }),
  blackjack,
  roulette,
  keno: (p, r) => keno(p, r, "single"),
  "keno-quad": (p, r) => keno(p, r, "quad"),
  slots,
  baccarat,
  derby,
};
