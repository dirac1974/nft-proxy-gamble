// Single source for user-facing brand strings. Rename the product here.
export const BRAND = {
  name: "Aurum",
  wordmark: "AURUM",
  sub: "CASINO",
  tagline: "Casino classics. Provably fair. Simulated value.",
  coinsPerCredit: 100,
} as const;

/** The standard line. Do not reword: docs/DEMO_SPEC.md hard rule 2. */
export const DEMO_NOTICE = "Demo. No real money. A live version would need a gambling licence.";
export const DEMO_RIBBON = "DEMO · No real money";

/** DEMO credits have no monetary value; 100 coins = 1.00 DEMO. */
export function formatCredits(coins: number): string {
  return `${(coins / BRAND.coinsPerCredit).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DEMO`;
}

export function formatCoins(coins: number): string {
  return Math.round(coins).toLocaleString("en-US");
}
