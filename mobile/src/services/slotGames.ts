import { keccak256, stringToBytes } from "viem";
import { useDemoStore } from "@/stores/demoStore";
import { oneShotApi, request, type OneShotResult, type OneShotSession } from "./api";
import type { RoundCheck } from "./baccaratFair";
import { hashServerSeed } from "./provablyFair";
import { playSlot, readSlotGame, type FeatureKind, type SlotGame, type SlotMath, type SlotRound } from "./slotGameEngine";
import { sampleIndex } from "./slotFair";

// Slots that are only a folder on the server (docs/SLOT_GAMES.md). The app gets the rules and the art from there and
// replays every round itself with the same engine.

export interface SlotSummary {
  id: string;
  title: string;
  minBet: number;
  maxBet: number;
  lines: number;
  features: FeatureKind[];
  rtp: number;
  palette: Record<string, string>;
  /** What a symbol's picture shows, where the art says so. */
  names: Record<string, string>;
  /** Art id to file type. */
  art: Record<string, string>;
  /** Art that is a row of equal frames. */
  anim: Record<string, { frames: number; ms: number }>;
  ambient: string | null;
}
export interface SlotDetail extends SlotSummary {
  math: SlotMath;
  config: string;
  configHash: string;
  game: SlotGame;
}
export type SlotSession = OneShotSession & { configHash?: string };
export interface SlotBet {
  amount: number;
}
export type SlotResult = OneShotResult & { round: SlotRound };

export const listSlots = async (): Promise<SlotSummary[]> => (await request<{ games: SlotSummary[] }>("/slot-games")).games;

export async function getSlot(id: string): Promise<SlotDetail> {
  const d = await request<Omit<SlotDetail, "game">>(`/slot-games/${encodeURIComponent(id)}`);
  if (keccak256(stringToBytes(d.config)) !== d.configHash) throw new Error("The game's rules do not match their fingerprint.");
  return { ...d, game: readSlotGame(JSON.parse(d.config)) };
}

export const slotApiFor = (id: string) => oneShotApi<SlotBet, { round: SlotRound }>(`Slot ${id}`, `/slot-games/${encodeURIComponent(id)}`);
export const artUrl = (id: string, asset: string): string => `${useDemoStore.getState().apiBase}/slot-games/${id}/art/${asset}`;

export const replaySlot = (game: SlotGame, bet: number, r: { serverSeed: string; clientSeed: string; nonce: number }): SlotRound =>
  playSlot(game, bet, (label, n) => sampleIndex(r.serverSeed, (round) => `${r.clientSeed}:${r.nonce}:slot:${label}:${round}`, n));

/** Plays the round again from the revealed seed, under the rules whose fingerprint came with the session. */
export function verifySlot(slot: Pick<SlotDetail, "game" | "configHash">, promisedRules: string | undefined, r: Omit<SlotResult, "newBalance">, bets: readonly SlotBet[]): RoundCheck {
  const bet = bets[0]!.amount;
  const mine = replaySlot(slot.game, bet, r);
  return {
    seedHashMatches: hashServerSeed(r.serverSeed) === r.serverSeedHash,
    outcomeMatches: promisedRules === slot.configHash && JSON.stringify(mine) === JSON.stringify(r.round),
    payoutMatches: r.totalReturn === mine.total && r.totalWagered === bet && r.results.length === 1 && r.results[0]!.payout === mine.total,
  };
}
