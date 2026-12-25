import { generateShoe, hashServerSeed } from "./provablyFair";

// Replays a whole blackjack round from the revealed seed and the player's own
// decisions, so hits, doubles, splits, dealer draws and the payout are all
// recomputed on the device.
// SYNC: mirrors backend/src/services/blackjack.ts.

export type ReplayAction = "hit" | "stand" | "double" | "split" | "insure" | "decline";

export interface ReplayResult {
  dealer: number[];
  hands: { cards: number[]; bet: number; ret: number }[];
  insurance: number;
  totalWagered: number;
  totalReturn: number;
}

interface Hand {
  cards: number[];
  bet: number;
  done: boolean;
  splitAces: boolean;
}

const value = (card: number): number => {
  const r = card % 13;
  return r <= 7 ? r + 2 : r <= 11 ? 10 : 11;
};

export function handTotal(cards: readonly number[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += value(c);
    if (value(c) === 11) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

const natural = (cards: readonly number[]) => cards.length === 2 && handTotal(cards).total === 21;

/** Throws when the actions could not have been played on this shoe. */
export function replayBlackjack(shoe: readonly number[], baseBet: number, actions: readonly ReplayAction[], hitsSoft17: boolean): ReplayResult {
  let cursor = 4;
  const draw = () => {
    const c = shoe[cursor++];
    if (c === undefined) throw new Error("shoe exhausted");
    return c;
  };
  const dealer = [shoe[1]!, shoe[3]!];
  const hands: Hand[] = [{ cards: [shoe[0]!, shoe[2]!], bet: baseBet, done: false, splitAces: false }];
  let insurance = 0;
  let active = 0;
  let next = 0;

  const dealerNatural = natural(dealer);
  const playerNatural = natural(hands[0]!.cards);
  let over = false;
  if (value(dealer[0]!) === 11) {
    const choice = actions[next++];
    if (choice !== "insure" && choice !== "decline") throw new Error("insurance choice missing");
    if (choice === "insure") insurance = Math.floor(baseBet / 2);
    over = dealerNatural || playerNatural;
  } else {
    over = (value(dealer[0]!) === 10 && dealerNatural) || playerNatural;
  }

  const advance = () => {
    while (active < hands.length) {
      const h = hands[active]!;
      if (!h.done && handTotal(h.cards).total !== 21) break;
      h.done = true;
      active++;
    }
  };

  if (!over) {
    advance();
    while (active < hands.length) {
      const h = hands[active]!;
      const a = actions[next++];
      if (a === "hit" && !h.splitAces) {
        h.cards.push(draw());
        if (handTotal(h.cards).total >= 21) h.done = true;
      } else if (a === "stand") {
        h.done = true;
      } else if (a === "double" && h.cards.length === 2 && !h.splitAces) {
        h.bet *= 2;
        h.cards.push(draw());
        h.done = true;
      } else if (a === "split" && h.cards.length === 2 && hands.length < 4 && value(h.cards[0]!) === value(h.cards[1]!)) {
        const aces = value(h.cards[0]!) === 11;
        const second: Hand = { cards: [h.cards.pop()!], bet: h.bet, done: aces, splitAces: aces };
        h.splitAces = aces;
        hands.splice(active + 1, 0, second);
        h.cards.push(draw());
        second.cards.push(draw());
        if (aces) h.done = true;
      } else {
        throw new Error("action does not fit the round");
      }
      advance();
    }
    if (hands.some((h) => handTotal(h.cards).total <= 21)) {
      for (;;) {
        const { total, soft } = handTotal(dealer);
        if (total < 17 || (total === 17 && soft && hitsSoft17)) dealer.push(draw());
        else break;
      }
    }
  }
  if (next !== actions.length) throw new Error("unused actions");

  const d = handTotal(dealer).total;
  const paid = hands.map((h) => {
    const p = handTotal(h.cards).total;
    let ret = 0;
    if (p > 21) ret = 0;
    else if (hands.length === 1 && natural(h.cards)) ret = dealerNatural ? h.bet : h.bet + Math.floor((h.bet * 3) / 2);
    else if (dealerNatural) ret = 0;
    else if (d > 21 || p > d) ret = h.bet * 2;
    else if (p === d) ret = h.bet;
    return { cards: h.cards, bet: h.bet, ret };
  });
  return {
    dealer,
    hands: paid,
    insurance,
    totalWagered: paid.reduce((a, h) => a + h.bet, insurance),
    totalReturn: paid.reduce((a, h) => a + h.ret, dealerNatural ? insurance * 3 : 0),
  };
}

export interface BlackjackClaim {
  dealer: number[];
  hands: { cards: number[]; bet: number }[];
  results?: { ret: number }[];
  totalWagered: number;
  totalReturn?: number;
}

export interface BlackjackRoundVerification {
  seedHashMatches: boolean;
  cardsMatch: boolean;
  payoutMatches: boolean;
}

const equal = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function verifyBlackjackRound(input: {
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  numDecks: number;
  dealerHitsSoft17: boolean;
  baseBet: number;
  actions: readonly ReplayAction[];
  claim: BlackjackClaim;
}): BlackjackRoundVerification {
  const seedHashMatches = hashServerSeed(input.serverSeed) === input.serverSeedHash;
  const { claim } = input;
  try {
    const shoe = generateShoe(input.serverSeed, input.clientSeed, input.numDecks);
    const r = replayBlackjack(shoe, input.baseBet, input.actions, input.dealerHitsSoft17);
    const cardsMatch =
      equal(r.dealer, claim.dealer) && r.hands.length === claim.hands.length && r.hands.every((h, i) => equal(h.cards, claim.hands[i]!.cards));
    const payoutMatches =
      r.totalReturn === claim.totalReturn &&
      r.totalWagered === claim.totalWagered &&
      r.hands.every((h, i) => h.bet === claim.hands[i]?.bet && (!claim.results || h.ret === claim.results[i]?.ret));
    return { seedHashMatches, cardsMatch, payoutMatches };
  } catch {
    return { seedHashMatches, cardsMatch: false, payoutMatches: false };
  }
}
