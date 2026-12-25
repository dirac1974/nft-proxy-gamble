import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { haptic, type ToastTone } from "@/components/ui";
import { classifyWin, type WinTier } from "@/components/WinOverlay";
import { useRgBlock } from "@/components/shell/RgBlockNotice";
import { MIN_CYCLE_MS, RESTRICTED_PLAY } from "@/config/compliance";
import { balanceApi, type OneShotResult, type OneShotSession } from "@/services/api";
import { commitmentFor, fairStatus, type Commitment } from "@/services/commitment";
import type { RoundCheck } from "@/services/baccaratFair";
import { playSound, preloadGroup, winSoundFor, type PreloadGroup } from "@/services/soundService";
import { useWalletStore } from "@/stores/walletStore";

// The part every one-shot table shares: keep a session committed ahead of the
// bets, play it, hold the balance back until the round has been shown.

export interface FairRound {
  check: RoundCheck;
  commitment: Commitment;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
}
export const roundOk = (c: RoundCheck) => c.seedHashMatches && c.outcomeMatches && c.payoutMatches;

/**
 * A tap that comes before the next round is committed still counts: it plays as
 * soon as the round is ready. Returns the function that remembers the tap.
 */
export function usePlayWhenReady(state: "idle" | "loading" | "ready" | "error", ready: boolean, play: () => unknown): () => void {
  const [waiting, setWaiting] = useState(false);
  const latest = useRef(play);
  latest.current = play;
  useEffect(() => {
    if (!waiting) return;
    if (ready) { setWaiting(false); void latest.current(); }
    else if (state === "error") setWaiting(false);
  }, [waiting, ready, state]);
  return useCallback(() => setWaiting(true), []);
}

export function tableError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (/insufficient/i.test(msg)) return "Not enough coins for that bet. Top up to keep playing.";
  if (/exceeds/i.test(msg)) return "That is over the table limit of 1,000 coins a round.";
  if (/session expired/i.test(msg)) return msg;
  if (/session/i.test(msg)) return "The table was reset. Check your balance and try again.";
  if (/network|fetch|timeout|connection/i.test(msg)) return "Can't reach the table. Check your connection and try again.";
  if (/signature/i.test(msg)) return "We couldn't verify your balance. Please sign in again.";
  return "Something went wrong with that round. Check your balance and try again.";
}

/** How long the result must stay up. Restricted play enforces a minimum game cycle. */
const holdFor = (startedAt: number, ms: number) => (RESTRICTED_PLAY ? Math.max(ms, startedAt + MIN_CYCLE_MS - Date.now()) : ms);

interface Options<Bet, R extends OneShotResult> {
  api: { startSession: () => Promise<OneShotSession>; play: (sessionId: string, bets: Bet[]) => Promise<R> };
  sounds: PreloadGroup;
  verify: (r: R, bets: Bet[]) => RoundCheck;
  /** The game sounds its own result, and loses quietly. */
  ownSounds?: boolean;
}

export function useOneShotTable<Bet, R extends OneShotResult>({ api, sounds, verify, ownSounds = false }: Options<Bet, R>) {
  const qc = useQueryClient();
  const isAuthenticated = useWalletStore((s) => s.isAuthenticated);
  const { data: balance = 0 } = useQuery({ queryKey: ["balance"], queryFn: balanceApi.get, enabled: isAuthenticated });
  const [session, setSession] = useState<OneShotSession | null>(null);
  const [sessionState, setSessionState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [pending, setPending] = useState<number | null>(null); // balance to show while a round runs
  const [fair, setFair] = useState<FairRound | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const [overlay, setOverlay] = useState<{ tier: WinTier; title: string; amount: number } | null>(null);
  const { intercept, notice } = useRgBlock();

  const mounted = useRef(true);
  const starting = useRef(false);
  const unsettled = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = useCallback((ms: number, fn: () => void) => {
    timers.current.push(setTimeout(() => mounted.current && fn(), ms));
  }, []);

  useEffect(() => {
    void preloadGroup(sounds);
    mounted.current = true;
    return () => {
      mounted.current = false;
      timers.current.forEach(clearTimeout);
      // Left mid-round: the coins have moved, so the cached balance is out of date.
      if (unsettled.current) void qc.invalidateQueries({ queryKey: ["balance"] });
    };
  }, [qc, sounds]);

  const warn = useCallback((message: string, tone: ToastTone = "warn") => setToast({ message, tone }), []);
  const fail = useCallback(
    (e: unknown) => {
      haptic("error");
      if (!intercept(e)) warn(tableError(e), "danger");
    },
    [intercept, warn],
  );

  const startSession = useCallback(async () => {
    if (starting.current) return;
    starting.current = true;
    setSessionState("loading");
    try {
      const s = await api.startSession();
      if (!mounted.current) return;
      setSession(s);
      setSessionState("ready");
    } catch (e) {
      if (!mounted.current) return;
      setSessionState("error");
      fail(e);
    } finally {
      starting.current = false;
    }
  }, [api, fail]);

  useEffect(() => {
    if (isAuthenticated && !session && sessionState === "idle") void startSession();
  }, [isAuthenticated, session, sessionState, startSession]);

  /** Plays the committed session. Resolves to the settled round, or null when it failed. */
  const play = useCallback(
    async (bets: Bet[], wager: number): Promise<R | null> => {
      if (!session || starting.current) {
        void startSession();
        return null;
      }
      starting.current = true; // hold the next commitment until this round resolves
      setSession(null);
      setSessionState("loading");
      setPending(balance - wager);
      unsettled.current = true;
      let result: R | null = null;
      try {
        result = await api.play(session.sessionId, bets);
      } catch (e) {
        unsettled.current = false;
        if (mounted.current) {
          setPending(null);
          fail(e);
        }
        void qc.invalidateQueries({ queryKey: ["balance"] });
      }
      starting.current = false;
      if (mounted.current) void startSession();
      return mounted.current ? result : null;
    },
    [session, balance, api, startSession, fail, qc],
  );

  /** Call once the round has been shown: releases the balance, the verdict and the win. */
  const reveal = useCallback(
    (r: R, bets: Bet[], title: string) => {
      const { serverSeed, serverSeedHash, clientSeed, nonce } = r;
      setFair({ check: verify(r, bets), commitment: commitmentFor(serverSeedHash), serverSeed, serverSeedHash, clientSeed, nonce });
      setPending(null);
      unsettled.current = false;
      qc.setQueryData(["balance"], r.newBalance);
      const tier = classifyWin(r.netProfit, r.totalWagered);
      if (tier === "medium" || tier === "big") {
        later(500, () => setOverlay({ tier, title, amount: r.netProfit }));
      } else {
        if (!ownSounds) void playSound(winSoundFor(r.netProfit, r.totalWagered));
        if (tier) haptic("success"); // never on a loss, a push or a loss dressed up as a win
      }
    },
    [later, qc, verify, ownSounds],
  );

  return {
    isAuthenticated,
    balance,
    shownBalance: pending ?? balance,
    session,
    sessionState,
    startSession,
    play,
    reveal,
    later,
    holdFor,
    warn,
    fair,
    fairState: fair ? fairStatus(roundOk(fair.check), fair.commitment) : session ? ("sealed" as const) : ("pending" as const),
    toast,
    hideToast: useCallback(() => setToast(null), []),
    overlay,
    dismissOverlay: useCallback(() => setOverlay(null), []),
    rgNotice: notice,
  };
}
