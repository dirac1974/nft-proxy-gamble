import { commitmentFor, expecting, fairStatus, rememberCommitment, resetCommitments, storedCommitment, withCommitment } from "@/services/commitment";
import { generateShoe, hashServerSeed } from "@/services/provablyFair";
import { replayBlackjack, verifyBlackjackRound, type ReplayAction } from "@/services/blackjackReplay";
import { deriveMultiplier, deriveStops, isSlotVerified, spinPay, verifySlotRound, type FairSpinInput } from "@/services/slotFair";
import { FEATURE_OPTIONS, gridFromStops } from "@/components/slot/slotMath";
import { kenoPaysMatch, pokerPaysMatch, roulettePaysMatch } from "@/services/payouts";
import { payFor } from "@/components/keno/kenoModel";
import { spots } from "@/components/roulette/rouletteModel";

const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn((k: string) => Promise.resolve(mockStore.get(k) ?? null)),
  setItemAsync: jest.fn((k: string, v: string) => Promise.resolve(void mockStore.set(k, v))),
  deleteItemAsync: jest.fn((k: string) => Promise.resolve(void mockStore.delete(k))),
}));
jest.mock("@/services/api", () => ({ request: jest.fn(), extractVerifiedBalance: jest.fn(() => 0) }));

const SEED = "a3f1c0de5eed0000000000000000000000000000000000000000000000000001";
const HASH = hashServerSeed(SEED);

beforeEach(() => {
  mockStore.clear();
  resetCommitments();
});

describe("server seed commitment", () => {
  const start = (hash: string, next = "0xnext") => () => Promise.resolve({ serverSeedHash: hash, nextServerSeedHash: next });
  const published = (hash: string | null) => () => Promise.resolve(hash);

  it("is checked when the hash was published beforehand, and remembers the next one", async () => {
    await withCommitment("u1", published("0xAA"), start("0xaa", "0xbb"));
    expect(commitmentFor("0xaa")).toBe("checked");
    expect(await storedCommitment("u1")).toBe("0xbb");
    await withCommitment("u1", published(null), start("0xbb", "0xcc")); // read failed: the remembered hash
    expect(commitmentFor("0xbb")).toBe("checked");
  });

  it("fails a late commitment: a seed other than the published one", async () => {
    await rememberCommitment("u1", "0xpromised");
    await withCommitment("u1", published("0xpromised"), start("0xreground"));
    expect(commitmentFor("0xreground")).toBe("mismatch");
    expect(fairStatus(true, commitmentFor("0xreground"))).toBe("failed");
  });

  it("also fails when only the remembered hash is available", async () => {
    await rememberCommitment("u1", "0xpromised");
    await withCommitment("u1", () => Promise.reject(new Error("offline")), start("0xreground"));
    expect(commitmentFor("0xreground")).toBe("mismatch");
  });

  it("asks the server to refuse any other seed, and retries when another device took it", async () => {
    const hashes = [`0x${"1".repeat(64)}`, `0x${"2".repeat(64)}`];
    let reads = 0;
    const sent: (string | undefined)[] = [];
    await withCommitment(
      "u1",
      () => Promise.resolve(hashes[reads++]!),
      (expected) => {
        sent.push(expected);
        if (sent.length === 1) return Promise.reject(Object.assign(new Error("stale"), { code: "SEED_COMMITMENT_STALE" }));
        return Promise.resolve({ serverSeedHash: expected!, nextServerSeedHash: "0xn" });
      },
    );
    expect(sent).toEqual(hashes);
    expect(commitmentFor(hashes[1]!)).toBe("checked");
    expect(expecting(hashes[0])).toEqual({ expectedServerSeedHash: hashes[0] });
    expect(expecting("nonsense")).toEqual({});
  });

  it("trusts a fresh read over a stale memory (another device played)", async () => {
    await rememberCommitment("u1", "0xstale");
    await withCommitment("u1", published("0xcurrent"), start("0xcurrent"));
    expect(commitmentFor("0xcurrent")).toBe("checked");
  });

  it("will not start without a commitment, and never calls an unchecked round verified", async () => {
    const begin = jest.fn(start("0xfirst"));
    await expect(withCommitment("u2", published(null), begin)).rejects.toThrow(/seed commitment/);
    expect(begin).not.toHaveBeenCalled();
    expect(commitmentFor("0xfirst")).toBe("unchecked");
    expect(fairStatus(true, "unchecked")).toBe("unchecked");
  });

  it("serialises parallel starts so each is checked against its own predecessor", async () => {
    let next = "0x1";
    const chained = () => () => {
      const mine = next;
      next = `${mine}1`;
      return Promise.resolve({ serverSeedHash: mine, nextServerSeedHash: next });
    };
    const read = () => Promise.resolve(next);
    await Promise.all([withCommitment("u1", read, chained()), withCommitment("u1", read, chained())]);
    expect([commitmentFor("0x1"), commitmentFor("0x11")]).toEqual(["checked", "checked"]);
  });
});

describe("blackjack: whole round", () => {
  // Find a client seed whose opening allows a hit (no ace or natural in play).
  const find = (actions: ReplayAction[], ok: (r: ReturnType<typeof replayBlackjack>) => boolean) => {
    for (let i = 0; i < 2000; i++) {
      const clientSeed = `c${i}`;
      try {
        const r = replayBlackjack(generateShoe(SEED, clientSeed, 6), 10, actions, true);
        if (ok(r)) return { clientSeed, r };
      } catch {
        /* actions do not fit this shoe */
      }
    }
    throw new Error("no shoe found");
  };
  const verify = (clientSeed: string, actions: ReplayAction[], claim: Parameters<typeof verifyBlackjackRound>[0]["claim"]) =>
    verifyBlackjackRound({ serverSeed: SEED, serverSeedHash: HASH, clientSeed, numDecks: 6, dealerHitsSoft17: true, baseBet: 10, actions, claim });
  const claimOf = (r: ReturnType<typeof replayBlackjack>) => ({
    dealer: [...r.dealer],
    hands: r.hands.map((h) => ({ cards: [...h.cards], bet: h.bet })),
    results: r.hands.map((h) => ({ ret: h.ret })),
    totalWagered: r.totalWagered,
    totalReturn: r.totalReturn,
  });
  const ok = { seedHashMatches: true, cardsMatch: true, payoutMatches: true };

  it("passes an honest hit and rejects a forged hit card or dealer draw", () => {
    const actions: ReplayAction[] = ["hit", "stand"];
    const { clientSeed, r } = find(actions, (x) => x.dealer.length > 2);
    expect(verify(clientSeed, actions, claimOf(r))).toEqual(ok);
    const forgedHit = claimOf(r);
    forgedHit.hands[0]!.cards[2] = (forgedHit.hands[0]!.cards[2]! + 1) % 52;
    expect(verify(clientSeed, actions, forgedHit).cardsMatch).toBe(false);
    const forgedDraw = claimOf(r);
    forgedDraw.dealer[2] = (forgedDraw.dealer[2]! + 1) % 52;
    expect(verify(clientSeed, actions, forgedDraw).cardsMatch).toBe(false);
  });

  it("replays splits and doubles and rejects a wrong payout", () => {
    const actions: ReplayAction[] = ["split", "stand", "stand"];
    const { clientSeed, r } = find(actions, (x) => x.hands.length === 2 && x.totalReturn > 0);
    expect(r.totalWagered).toBe(20);
    expect(verify(clientSeed, actions, claimOf(r))).toEqual(ok);
    expect(verify(clientSeed, actions, { ...claimOf(r), totalReturn: r.totalReturn - 1 }).payoutMatches).toBe(false);
    const doubled = find(["double"], (x) => x.hands[0]!.bet === 20);
    expect(verify(doubled.clientSeed, ["double"], claimOf(doubled.r))).toEqual(ok);
  });

  it("fails when the round does not fit the player's own actions", () => {
    const { clientSeed, r } = find(["hit", "stand"], () => true);
    expect(verify(clientSeed, ["stand"], claimOf(r)).cardsMatch).toBe(false);
  });
});

describe("slot: every feature spin and the payout", () => {
  const ruby = FEATURE_OPTIONS.find((o) => o.id === "ruby")!;
  const spin = (cs: string, nonce: number): FairSpinInput => {
    const stops = deriveStops(SEED, cs, nonce);
    return {
      nonce,
      stops,
      grid: gridFromStops(stops),
      multiplier: nonce ? deriveMultiplier(SEED, cs, nonce, ruby.multipliers, ruby.weights) : null,
    };
  };
  const scat = (s: FairSpinInput) => s.grid.flat().filter((x) => x === "SCAT").length;
  // A client seed whose base spin triggers the feature.
  let cs = "";
  const round: FairSpinInput[] = [];
  let total = 0;
  beforeAll(() => {
    for (let i = 0; !cs; i++) if (scat(spin(`s${i}`, 0)) >= 3) cs = `s${i}`;
    round.push(spin(cs, 0));
    let awarded = ruby.spins;
    let retriggers = 0;
    for (let n = 1; n <= awarded; n++) {
      round.push(spin(cs, n));
      if (scat(round[n]!) >= 3 && retriggers < 3) {
        retriggers++;
        awarded += ruby.spins;
      }
    }
    total = round.reduce((a, s) => a + spinPay(s.grid, 1, s.multiplier ?? 1), 0);
  });
  const run = (spins: FairSpinInput[], totalReturn: number) =>
    verifySlotRound(SEED, HASH, cs, spins, ruby, { betLevel: 1, totalReturn });

  it("passes an honest feature", () => {
    expect(isSlotVerified(run(round, total))).toBe(true);
  });

  it("rejects a shortened feature even when the payout is adjusted to suit", () => {
    const cut = round.slice(0, -1);
    const v = run(cut, cut.reduce((a, s) => a + spinPay(s.grid, 1, s.multiplier ?? 1), 0));
    expect(v.lengthMatches).toBe(false);
    expect(isSlotVerified(v)).toBe(false);
  });

  it("rejects a missing multiplier", () => {
    const v = run(round.map((s, i) => (i === 1 ? { ...s, multiplier: null } : s)), total);
    expect(v.multipliersMatch).toBe(false);
    expect(isSlotVerified(v)).toBe(false);
  });

  it("rejects a wrong payout and a dropped feature", () => {
    expect(run(round, total - 1).payoutMatches).toBe(false);
    const v = verifySlotRound(SEED, HASH, cs, [round[0]!], null, { betLevel: 1, totalReturn: spinPay(round[0]!.grid, 1) });
    expect(v.lengthMatches).toBe(false);
  });
});

describe("payouts recomputed for the other games", () => {
  it("roulette", () => {
    const bets = [
      { ...spots.outside("red"), amount: 5 },
      { ...spots.outside("even"), amount: 5 },
    ];
    const honest = { totalReturn: 10, results: [{ payout: 10 }, { payout: 0 }] };
    expect(roulettePaysMatch(7, bets, honest)).toBe(true);
    expect(roulettePaysMatch(7, bets, { totalReturn: 9, results: [{ payout: 9 }, { payout: 0 }] })).toBe(false);
    expect(roulettePaysMatch(7, bets, { ...honest, totalReturn: 0 })).toBe(false);
  });

  it("keno caps each card at 500,000 coins, not the round", () => {
    expect(payFor(8, 8, 50)).toBe(500_000);
    const drawn = Array.from({ length: 20 }, (_, i) => i + 1);
    const cards = [
      { spots: [1, 2, 3, 4, 5, 6, 7, 8], bet: 50 },
      { spots: [1, 2, 3, 4, 5, 6, 7, 9], bet: 50 },
    ];
    expect(kenoPaysMatch(drawn, cards, { totalReturn: 1_000_000, results: [{ payout: 500_000 }, { payout: 500_000 }] })).toBe(true);
    expect(kenoPaysMatch(drawn, cards, { totalReturn: 500_000, results: [{ payout: 500_000 }, { payout: 0 }] })).toBe(false);
  });

  it("video poker, including the max-bet royal", () => {
    const royal = [8, 9, 10, 11, 12];
    expect(pokerPaysMatch(royal, "jacks-or-better", 5, { payout: 4000, rank: "ROYAL_FLUSH" })).toBe(true);
    expect(pokerPaysMatch(royal, "jacks-or-better", 4, { payout: 1000, rank: "ROYAL_FLUSH" })).toBe(true);
    expect(pokerPaysMatch(royal, "jacks-or-better", 5, { payout: 1250, rank: "ROYAL_FLUSH" })).toBe(false);
  });
});
