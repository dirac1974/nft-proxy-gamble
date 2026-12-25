import { create } from "zustand";
import { fitBet } from "@/services/videoPoker/bets";
import type { Play } from "@/services/videoPoker/engine";

/** The video poker bet last chosen. The pay table is the operator's choice, so it is not part of it. */
export type PokerChosen = Omit<Play, "table">;

interface GameState {
  coinBalance: number;
  setBalance: (balance: number) => void;
  poker: PokerChosen;
  setPoker: (bet: Partial<PokerChosen>) => void;
}

export const useGameStore = create<GameState>((set) => ({
  coinBalance: 0,
  setBalance: (coinBalance) => set({ coinBalance }),
  poker: { game: "jacks-or-better", mode: "hands", lines: 1, coins: 5, coinValue: 1 },
  setPoker: (bet) => set((s) => ({ poker: fitBet({ ...s.poker, ...bet }) })),
}));
