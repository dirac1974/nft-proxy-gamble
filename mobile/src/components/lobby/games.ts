import type { Href } from "expo-router";

export type GameId = "video-poker" | "blackjack" | "roulette" | "keno" | "keno-quad" | "slot" | "baccarat" | "derby";
export type GameSection = "machines" | "tables";

export interface GameInfo {
  id: GameId | `studio-${string}`;
  title: string;
  description: string;
  route: Href;
  section: GameSection;
  isNew?: boolean;
  // Return-to-player, only where it follows from backend rules:
  //  video poker — depends on the pay table the operator has chosen; the game menu shows each one
  //  blackjack   — backend/src/services/blackjack.ts header: "House edge ≈ 0.5%" (6 decks, 3:2)
  //  roulette    — backend/src/services/roulette.ts single zero, 37 pockets, 35:1 straight (36/37 = 97.3%)
  rtp: string;
  // Bet limits from backend route validation:
  //  videopoker/engine.ts MAX_STAKE 1000, blackjack.ts BJ_MIN_BET/BJ_MAX_BET 1–500,
  //  roulette.ts amount ≥ 1 with MAX_TOTAL_WAGER 1000 per spin
  betRange: string;
}

export const GAMES: GameInfo[] = [
  // Slot: backend/src/services/slots.ts — RTP 95.49–95.51% (all free-game options), 25–500 coins.
  {
    id: "slot",
    title: "Lion Lantern Night",
    description: "243 ways to win. Free games with wild multipliers.",
    route: "/games/slot",
    section: "machines",
    rtp: "Pays back about 95.5%",
    betRange: "Bet 25–500 coins",
    isNew: true,
  },
  {
    id: "video-poker",
    title: "Video Poker",
    description: "23 games, up to 100 hands, reels and multipliers.",
    route: "/games/video-poker",
    section: "machines",
    rtp: "Each game shows its return",
    betRange: "Bet 1–1,000 coins",
    isNew: true,
  },
  {
    id: "blackjack",
    title: "Blackjack",
    description: "Beat the dealer to 21. Blackjack pays 3 to 2.",
    route: "/games/blackjack",
    section: "tables",
    rtp: "Pays back up to 99.38%",
    betRange: "Bet 1–500 coins",
  },
  {
    id: "roulette",
    title: "Roulette",
    description: "Single-zero European wheel.",
    route: "/games/roulette",
    section: "tables",
    rtp: "Pays back 97.3%",
    betRange: "Bet 1–1,000 coins",
  },
  // Baccarat: backend/src/services/baccarat.ts. Exact returns in demo/math/RESULTS.md.
  {
    id: "baccarat",
    title: "Baccarat",
    description: "Player or banker, closest to nine. No commission.",
    route: "/games/baccarat",
    section: "tables",
    rtp: "Pays back up to 98.98%",
    betRange: "Bet 1–1,000 coins",
    isNew: true,
  },
  // Horse racing: backend/src/services/derby.ts. 96% on every win bet, 94–96% on pairs.
  {
    id: "derby",
    title: "Golden Mile Derby",
    description: "Six mechanical horses, two laps, new odds every race.",
    route: "/games/derby",
    section: "machines",
    rtp: "Pays back up to 96%",
    betRange: "Bet 10–1,000 coins",
    isNew: true,
  },
  // Keno: backend/src/services/keno.ts — RTP 92.5–94.4% by spot count, bets 10/20/50 per card.
  {
    id: "keno",
    title: "Midnight Keno",
    description: "Pick up to 10 numbers. 20 balls are drawn.",
    route: { pathname: "/games/keno", params: { mode: "single" } },
    section: "machines",
    rtp: "Pays back about 93.5%",
    betRange: "Bet 10–50 coins",
    isNew: true,
  },
  {
    id: "keno-quad",
    title: "Midnight Keno ×4",
    description: "Play up to four cards against one draw.",
    route: { pathname: "/games/keno", params: { mode: "quad" } },
    section: "machines",
    rtp: "Pays back about 93.5%",
    betRange: "Bet 10–200 coins",
    isNew: true,
  },
];
