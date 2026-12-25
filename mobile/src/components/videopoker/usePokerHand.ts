import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { haptic, type ToastTone } from "@/components/ui";
import { useRgBlock } from "@/components/shell/RgBlockNotice";
import { roundOk, tableError, type FairRound } from "@/components/table/useOneShotTable";
import { MIN_CYCLE_MS, RESTRICTED_PLAY } from "@/config/compliance";
import { motion } from "@/theme";
import { balanceApi, gameApi } from "@/services/api";
import { commitmentFor, fairStatus } from "@/services/commitment";
import { betRemembered, verifyPoker, type PokerHand, type PokerResult } from "@/services/pokerFair";
import { stakeOf } from "@/services/videoPoker/bets";
import { gameOf, type Play } from "@/services/videoPoker/engine";
import { playSound } from "@/services/soundService";
import { useSettingsStore } from "@/stores/settingsStore";
import { useWalletStore } from "@/stores/walletStore";
import { cabTiming } from "./cabinet";
import { REEL_FIRST_MS, REEL_STEP_MS } from "./ReelWindow";

// One hand of video poker from the deal to the last credit, for every way of playing. The server decides everything;
// this only shows it in time.

export type PokerPhase = "idle" | "dealing" | "dealt" | "drawing" | "drawn";
/** What the api attaches to a refused request. No status: the answer never came. */
const refusal = (e: unknown) => e as { status?: number; code?: string };
const NONE = [false, false, false, false, false];
/** The hands after the first one all turn over within this time, however many there are. */
const OTHERS_MS = 1300;
const TICK_MS = 50;
/** A win this many times the bet, after the bet itself, gets the big screen. */
const BIG = 20;

export function usePokerHand() {
  const qc = useQueryClient();
  const isAuthenticated = useWalletStore((s) => s.isAuthenticated);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const { data: balance = 0, isSuccess: balanceKnown } = useQuery({ queryKey: ["balance"], queryFn: balanceApi.get, enabled: isAuthenticated });
  const { intercept, notice } = useRgBlock();

  const [phase, setPhase] = useState<PokerPhase>("idle");
  const [hand, setHand] = useState<(PokerHand & { gameType?: string }) | null>(null);
  const [holds, setHolds] = useState<boolean[]>(NONE);
  const [result, setResult] = useState<PokerResult | null>(null);
  /** Hands turned over so far. */
  const [shown, setShown] = useState(0);
  const [done, setDone] = useState(false);
  const [cooling, setCooling] = useState(false);
  const [win, setWin] = useState(0);
  const [credit, setCredit] = useState<number | null>(null); // what the meter shows while it differs from the balance
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const [overlay, setOverlay] = useState<{ tier: "big" | "medium"; title: string; amount: number } | null>(null);
  const [round, setRound] = useState(0);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mounted = useRef(true);
  const working = useRef(false);
  const startedAt = useRef(0);
  const settled = useRef(true);
  const later = useCallback((ms: number, fn: () => void) => void timers.current.push(setTimeout(() => mounted.current && fn(), ms)), []);
  const clear = useCallback(() => { timers.current.forEach(clearTimeout); timers.current = []; }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clear();
      if (!settled.current) void qc.invalidateQueries({ queryKey: ["balance"] });
    };
  }, [clear, qc]);

  const warn = useCallback((message: string, tone: ToastTone = "warn") => setToast({ message, tone }), []);
  const carryKey = (b: Play) => ["poker-carry", b.game, b.lines, b.coinValue];

  /** Show a hand that is waiting for its draw. */
  const resume = useCallback((h: PokerHand) => {
    clear();
    setHand(h); setHolds(NONE); setResult(null); setShown(0); setDone(false); setWin(0); setCredit(null);
    setRound((n) => n + 1);
    setPhase("dealt");
  }, [clear]);

  const deal = useCallback(async (bet: Play): Promise<"dealt" | "tables" | "failed"> => {
    if (working.current) return "failed";
    const stake = stakeOf(bet);
    if (balanceKnown && balance < stake) {
      haptic("warning");
      warn(`This bet is ${stake} coins and you have ${balance}. Lower it, or tap + to add coins.`);
      return "failed";
    }
    working.current = true;
    startedAt.current = Date.now();
    clear();
    setOverlay(null); setResult(null); setHand(null); setHolds(NONE); setShown(0); setDone(false); setWin(0); setToast(null);
    setCredit(balance - stake);
    setRound((n) => n + 1);
    setPhase("dealing");
    settled.current = false;
    let sent = false;
    try {
      const s = await gameApi.startSession(bet);
      sent = true;
      const d = await gameApi.deal(s.sessionId);
      if (!mounted.current) return "failed";
      setHand({ sessionId: s.sessionId, bet, gameType: s.gameType, stake: s.stake, serverSeedHash: s.serverSeedHash, clientSeed: s.clientSeed, dealtCards: d.dealtCards, times: d.times });
      setPhase("dealt");
      if (bet.mode === "carry") qc.setQueryData(carryKey(bet), Array(bet.lines).fill(1));
      if (reduceMotion) void playSound("vp_deal");
      else for (let i = 0; i < 5; i++) later(i * cabTiming.dealStep, () => void playSound("vp_deal"));
      return "dealt";
    } catch (e) {
      if (!mounted.current) return "failed";
      haptic("error");
      const { status, code } = refusal(e);
      // The deal may have gone through although its answer was lost: ask before saying it failed.
      const waiting = sent && !status ? await gameApi.open().catch(() => null) : null;
      if (!mounted.current) return "failed";
      if (waiting) { resume(waiting); void qc.invalidateQueries({ queryKey: ["balance"] }); return "dealt"; }
      setPhase("idle"); setCredit(null);
      settled.current = true;
      if (code === "PAY_TABLE_CHANGED") warn("The house changed this game's pay table. The new pays are shown now. Deal again if you like them.");
      else if (code === "GAME_CLOSED") warn("This game is closed right now. Pick another one.");
      else if (!intercept(e)) warn(tableError(e), "danger");
      void qc.invalidateQueries({ queryKey: ["balance"] });
      return code === "PAY_TABLE_CHANGED" || code === "GAME_CLOSED" ? "tables" : "failed";
    } finally {
      working.current = false;
    }
  }, [balance, balanceKnown, clear, intercept, later, qc, reduceMotion, resume, warn]);

  /** Everything turned over and paid, now. */
  const finish = useCallback((h: PokerHand, r: PokerResult & { newBalance: number }, quick: boolean) => {
    clear();
    setShown(r.lines.length);
    const end = () => {
      clear();
      setDone(true); setWin(r.payout); setCredit(null);
      settled.current = true;
      qc.setQueryData(["balance"], r.newBalance);
      const wait = RESTRICTED_PLAY ? startedAt.current + MIN_CYCLE_MS - Date.now() : 0;
      if (wait > 0) { setCooling(true); later(wait, () => setCooling(false)); }
      const net = r.payout - h.stake;
      if (r.payout === 0) return void playSound("vp_game_over");
      if (net <= 0) return void playSound("vp_credit_tick"); // some or all of the bet came back: no fanfare
      const big = net >= BIG * h.stake;
      void playSound(big ? "vp_win_big" : "vp_win");
      if (!big) return haptic("success");
      const best = r.lines.reduce((a, l) => (l.win > a.win ? l : a));
      const same = r.lines.filter((l) => l.rank === best.rank).length;
      const label = gameOf(h.bet.game)!.rows.find((x) => x.code === best.rank)!.label;
      later(500, () => setOverlay({ tier: net >= 100 * h.stake ? "big" : "medium", title: same > 1 ? `${label} ×${same}` : label, amount: net }));
    };
    const counted = r.lines.length === 1 || h.bet.mode === "reel";
    if (quick || reduceMotion || !counted || r.payout <= h.stake) return end();
    // Count a single win up, a tick per step.
    const big = r.payout >= BIG * h.stake;
    const steps = Math.min(r.payout, big ? cabTiming.rackPremiumSteps : cabTiming.rackMaxSteps);
    const each = Math.min(90, (big ? cabTiming.rackPremiumMs : cabTiming.rackNormalMs) / steps);
    for (let n = 1; n < steps; n++) {
      later(n * each, () => {
        const paid = Math.round((r.payout * n) / steps);
        setWin(paid); setCredit(r.newBalance - r.payout + paid);
        void playSound("vp_credit_tick");
      });
    }
    later(steps * each, end);
  }, [clear, later, qc, reduceMotion]);

  /** Draws whose answer never came. */
  const tried = useRef<string[]>([]);
  const latest = useRef<(PokerResult & { newBalance: number }) | null>(null);
  const draw = useCallback(async () => {
    if (working.current || !hand || phase !== "dealt") return;
    working.current = true;
    settled.current = false;
    setPhase("drawing");
    try {
      // Refused because it is already settled: the answer to an earlier try was lost. Show that hand as it was drawn.
      const mine = `${hand.sessionId}:${holds.join()}`;
      const r = await gameApi.draw(hand.sessionId, [...holds]).catch(async (e: unknown) => {
        if (!refusal(e).status) tried.current.push(mine);
        if (refusal(e).status !== 409) throw e;
        const s = await gameApi.settled(hand.sessionId).catch(() => { throw e; });
        // Drawn with other cards than this device ever sent: from another tab. Not a hand to show as one's own.
        if (!tried.current.includes(`${hand.sessionId}:${s.holds.join()}`)) throw e;
        return s;
      });
      if (!mounted.current) return;
      setHolds(r.holds);
      latest.current = r;
      setCredit(r.newBalance - r.payout);
      setResult(r);
      setPhase("drawn");
      if (hand.bet.mode === "carry") qc.setQueryData(carryKey(hand.bet), r.lines.map((l) => l.next));
      const drawn = r.holds.filter((h) => !h).length;
      const reel = hand.bet.mode === "reel";
      if (reduceMotion) { if (drawn) void playSound("vp_draw"); return finish(hand, r, true); }
      const beat = (i: number) => (reel ? REEL_FIRST_MS + i * REEL_STEP_MS : i * cabTiming.drawStep);
      for (let i = 0; i < drawn; i++) later(beat(i), () => void playSound("vp_draw"));
      const first = drawn ? beat(drawn - 1) + (reel ? 0 : motion.flip) + 60 : 60;
      if (reel || r.lines.length === 1) return later(first, () => finish(hand, r, false));
      // The first hand, then the others in order, each adding its win to the meter.
      const rest = r.lines.length - 1;
      const ticks = Math.min(rest, Math.ceil(OTHERS_MS / TICK_MS));
      const each = Math.min(240, OTHERS_MS / ticks);
      const upTo = (n: number) => {
        setShown(n);
        const paid = r.lines.slice(0, n).reduce((a, l) => a + l.win, 0);
        setWin(paid); setCredit(r.newBalance - r.payout + paid);
      };
      later(first, () => upTo(1));
      let before = 1;
      for (let t = 1; t <= ticks; t++) {
        const n = 1 + Math.round((rest * t) / ticks), from = before;
        before = n;
        later(first + 120 + t * each, () => {
          upTo(n);
          if (r.lines.slice(from, n).some((l) => l.win > 0)) void playSound("vp_credit_tick");
          else if (t % 2) void playSound("vp_draw");
        });
      }
      later(first + 120 + ticks * each + 200, () => finish(hand, r, false));
    } catch (e) {
      if (!mounted.current) return;
      haptic("error");
      const { status } = refusal(e);
      if (status === 409 || status === 404) {
        setPhase("idle"); setHand(null); setCredit(null);
        warn("That hand was already finished. Your balance is up to date.");
        void qc.invalidateQueries({ queryKey: ["balance"] });
        void qc.invalidateQueries({ queryKey: ["poker-carry"] });
      } else {
        setPhase("dealt"); // the hand waits: draw again
        if (!intercept(e)) warn("Can't reach the table. Your hand is safe: draw again in a moment.", "danger");
      }
    } finally {
      working.current = false;
    }
  }, [hand, holds, phase, finish, intercept, later, qc, reduceMotion, warn]);

  const toggleHold = useCallback((i: number) => {
    if (phase !== "dealt") return;
    haptic("light");
    void playSound(holds[i] ? "vp_unhold" : "vp_hold");
    setHolds((h) => h.map((x, n) => (n === i ? !x : x)));
  }, [phase, holds]);

  /** Back to an empty table, for another bet. */
  const reset = useCallback(() => {
    if (phase !== "drawn" && phase !== "idle") return;
    if (phase === "drawn" && latest.current && !done) qc.setQueryData(["balance"], latest.current.newBalance);
    clear();
    settled.current = true;
    setPhase("idle"); setHand(null); setResult(null); setHolds(NONE); setShown(0); setDone(false); setWin(0); setCredit(null); setOverlay(null);
  }, [clear, done, phase, qc]);

  const fair = useMemo<FairRound | null>(
    () => (hand && result ? { check: verifyPoker(hand, result), commitment: betRemembered(hand) ? commitmentFor(hand.serverSeedHash) : "unchecked", serverSeed: result.serverSeed, serverSeedHash: hand.serverSeedHash, clientSeed: hand.clientSeed, nonce: 0 } : null),
    [hand, result],
  );

  return {
    isAuthenticated, phase, hand, holds, result, shown, done, cooling, win, round, toast, overlay, fair, notice, warn,
    credit: credit ?? balance,
    busy: phase === "dealing" || phase === "drawing",
    fairState: fair ? fairStatus(roundOk(fair.check), fair.commitment) : hand ? ("sealed" as const) : ("pending" as const),
    deal, draw, resume, toggleHold, reset,
    skip: () => { if (!RESTRICTED_PLAY && phase === "drawn" && !done && hand && latest.current) finish(hand, latest.current, true); },
    hideToast: useCallback(() => setToast(null), []),
    dismissOverlay: useCallback(() => setOverlay(null), []),
  };
}
