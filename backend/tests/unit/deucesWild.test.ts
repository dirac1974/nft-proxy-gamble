import { classify5, evaluateDeucesWild, type DeucesRank } from "../../src/services/pokerVariants";

// Reference: the definition itself. Replace the deuces by every possible card and
// keep the best category. classify5 ignores card order, so each set of
// replacements is tried once.
const ORDER: DeucesRank[] = ["LOSE", "THREE_OF_A_KIND", "STRAIGHT", "FLUSH", "FULL_HOUSE", "FOUR_OF_A_KIND", "STRAIGHT_FLUSH", "FIVE_OF_A_KIND", "WILD_ROYAL"];
const PAYS: Partial<Record<string, DeucesRank>> = { ROYAL_FLUSH: "WILD_ROYAL" };

function reference(naturals: number[]): DeucesRank {
  let best = 0;
  const fill = (hand: number[], from: number): void => {
    if (hand.length === 5) {
      const { cat } = classify5(hand);
      best = Math.max(best, ORDER.indexOf(PAYS[cat] ?? (cat as DeucesRank)));
      return;
    }
    for (let c = from; c < 52; c++) fill([...hand, c], c);
  };
  fill(naturals, 0);
  return ORDER[best];
}

// Renaming suits cannot change a hand's category, so hands are grouped by ranks
// plus suit pattern and the reference is worked out once per group.
function groupKey(naturals: number[]): string {
  const cards = naturals.map((c) => [c % 13, Math.floor(c / 13)] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const names = new Map<number, number>();
  return cards.map(([r, s]) => `${r}.${names.get(s) ?? (names.set(s, names.size), names.size - 1)}`).join(" ");
}

function* subsets(from: number[], k: number, start = 0): Generator<number[]> {
  if (k === 0) return yield [];
  for (let i = start; i <= from.length - k; i++) for (const rest of subsets(from, k - 1, i + 1)) yield [from[i], ...rest];
}

const DEUCES = [0, 13, 26, 39];
const OTHERS = Array.from({ length: 52 }, (_, i) => i).filter((c) => c % 13 !== 0);

describe("Deuces Wild: direct evaluation equals trying every substitution", () => {
  it.each([
    [1, 4 * 194_580],
    [2, 6 * 17_296],
    [3, 4 * 1_128],
  ])("every hand with %i deuces (%i hands)", (w, expected) => {
    const known = new Map<string, DeucesRank>();
    const wilds = [...subsets(DEUCES, w)];
    let hands = 0;
    const wrong: unknown[] = [];
    for (const naturals of subsets(OTHERS, 5 - w)) {
      const key = groupKey(naturals);
      let want = known.get(key);
      if (!want) known.set(key, (want = reference(naturals)));
      for (const d of wilds) {
        hands++;
        const got = evaluateDeucesWild([...d, ...naturals]);
        if (got !== want && wrong.length < 5) wrong.push({ hand: [...d, ...naturals], got, want });
      }
    }
    expect(wrong).toEqual([]);
    expect(hands).toBe(expected);
  }, 60_000);

  it("every hand with four deuces", () => {
    for (const c of OTHERS) expect(evaluateDeucesWild([...DEUCES, c])).toBe("FOUR_DEUCES");
  });
});
