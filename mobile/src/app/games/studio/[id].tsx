import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { AppText, Button, EmptyState, FairnessBadge, GameHeader, Screen, Sheet, Toast, haptic } from "@/components/ui";
import { BetStepper, RoundToggle, SpinButton, WinBanner, type BannerTone } from "@/components/slot/Controls";
import { Scenery } from "@/components/studioslot/Ambient";
import { SlotSymbol, symbolName } from "@/components/studioslot/SlotArt";
import { FRAME, SlotBoard, type Board } from "@/components/studioslot/SlotBoard";
import { FeatureBar, FeatureCard, PrizeRow, topPrizes, type CardState, type FeatureState } from "@/components/studioslot/Stage";
import { WAVE } from "@/components/studioslot/TideLayer";
import { FEEL, bigWinTitle, chimeRate, countMs, planSpin, showMs, spinSound, type SpinPlan } from "@/components/studioslot/timing";
import { useCountUp } from "@/components/studioslot/useCountUp";
import { FairRoundSheet, NetLine, PayRow } from "@/components/table/TableParts";
import { useOneShotTable, usePlayWhenReady } from "@/components/table/useOneShotTable";
import { useLayout } from "@/components/layout/useLayout";
import { WinOverlay, classifyWin } from "@/components/WinOverlay";
import { formatCoins } from "@/config/brand";
import { playLoop, playSound, stopAllLoops, stopLoop, type SfxKey } from "@/services/soundService";
import type { FeatureKind, SlotRound, SlotSpin, TideItem } from "@/services/slotGameEngine";
import { artUrl, getSlot, slotApiFor, verifySlot, type SlotBet, type SlotDetail, type SlotResult, type SlotSession } from "@/services/slotGames";
import { useSettingsStore } from "@/stores/settingsStore";
import { useUiStore } from "@/stores/uiStore";
import { palette, spacing } from "@/theme";

/** One screen for every slot that is a folder on the server. */
export default function StudioSlotScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: slot, isError, refetch } = useQuery({ queryKey: ["slot-game", id], queryFn: () => getSlot(id), staleTime: Infinity, retry: 1 });
  if (slot) return <StudioSlot key={slot.configHash} slot={slot} reload={() => void refetch()} />;
  return (
    <Screen edges={["top", "bottom"]} header={<GameHeader title="Slot" balance={0} />}>
      <View style={styles.center}>
        {isError ? (
          <EmptyState icon="cloud-offline-outline" title="This game didn't load" body="Check that the demo is running, then try again." cta={{ label: "Try again", onPress: () => void refetch() }} />
        ) : (
          <ActivityIndicator color={palette.gold} size="large" />
        )}
      </View>
    </Screen>
  );
}

interface Banner {
  message: string;
  sub: string | null;
  tone: BannerTone;
}
const IDLE: Banner = { message: "Good luck", sub: null, tone: "idle" };
const SCENES: Record<FeatureKind, string> = { free: "free_games", hold: "hold_and_spin", tide: "rising_tide" };
const REST: SpinPlan = { stops: [], tense: [], hits: [], chasing: [], end: 0 };

function StudioSlot({ slot, reload }: { slot: SlotDetail; reload: () => void }) {
  const { game } = slot;
  const api = useMemo(() => slotApiFor(slot.id), [slot.id]);
  const rules = useRef<string | undefined>(undefined); // fingerprint shown before the bet
  const verify = useCallback((r: SlotResult, bets: SlotBet[]) => verifySlot(slot, rules.current, r, bets), [slot]);
  const table = useOneShotTable<SlotBet, SlotResult>({ api, sounds: "slot", verify, ownSounds: true });
  const { later, dismissOverlay } = table;
  const session = table.session as SlotSession | null;
  const still = useSettingsStore((s) => s.reduceMotion);
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);
  const { isDesktop, width, height } = useLayout();
  const sideways = width > height && height < 560; // a phone on its side: controls beside the reels

  const bets = game.bets.map((b) => b.credits);
  const [bet, setBet] = useState(bets[0]!);
  const [busy, setBusy] = useState(false);
  const [arming, setArming] = useState(false);
  const [banner, setBanner] = useState<Banner>(IDLE);
  const [win, setWin] = useState<{ to: number; ms: number } | null>(null);
  const [feature, setFeature] = useState<FeatureKind | null>(null);
  const [counting, setCounting] = useState<FeatureState | null>(null);
  const [card, setCard] = useState<CardState | null>(null);
  const [hit, setHit] = useState<string | null>(null);
  const [last, setLast] = useState<{ net: number; wagered: number; returned: number } | null>(null);
  const [sheet, setSheet] = useState<"fair" | "rules" | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [board, setBoard] = useState<Board>(() => ({ id: 0, grid: Array.from({ length: game.rows }, (_, row) => game.reels.map((r) => r.symbols[(row * 3 + 1) % r.symbols.length]!)), plan: { ...REST, stops: game.reels.map(() => 0) }, wins: [], held: null, tide: null, lit: null, snap: true }));
  const prizes = useMemo(() => topPrizes(game), [game]);
  const winShown = useCountUp(win?.to ?? null, win?.ms ?? 0, (win?.to ?? 0) > bet);

  // The server restarted with different rules: read them again rather than play under the old ones.
  const stale = !!session?.configHash && session.configHash !== slot.configHash;
  useEffect(() => {
    if (stale) reload();
  }, [stale, reload]);

  useEffect(() => {
    // Neither the first spin nor the first win should wait for its pictures.
    for (const id of Object.keys(slot.art)) Image.prefetch(artUrl(slot.id, id)).catch(() => undefined);
    return () => void stopAllLoops();
  }, [slot]);

  // A pause that Skip can end early. Nothing resolves after the screen is gone.
  const skipping = useRef(false);
  const round = useRef(0);
  const wake = useRef<(() => void) | null>(null);
  const pause = useCallback(
    (ms: number) =>
      new Promise<void>((done) => {
        if (skipping.current) return done();
        let open = true;
        const go = () => {
          if (!open) return;
          open = false;
          wake.current = null;
          done();
        };
        wake.current = go;
        later(ms, go);
      }),
    [later],
  );
  const next = useCallback(() => wake.current?.(), []);
  const skip = useCallback(() => {
    skipping.current = true;
    void stopAllLoops();
    wake.current?.();
  }, []);
  const sound = useCallback((key: SfxKey, rate?: number) => {
    if (!skipping.current) void playSound(key, rate);
  }, []);
  const count = useCallback((to: number, ms: number) => setWin({ to, ms: skipping.current || still ? 0 : ms }), [still]);
  const showCard = useCallback(
    async (c: CardState, ms: number) => {
      if (skipping.current) return;
      setCard(c);
      await pause(ms);
      setCard(null);
      await pause(still ? 0 : 240);
    },
    [pause, still],
  );

  /** The symbols that have just started a feature. */
  const celebrate = useCallback(
    async (symbol: string) => {
      setBoard((b) => ({ ...b, wins: [], lit: symbol }));
      haptic("heavy");
      sound("slot_gong");
      await pause(still ? 300 : showMs(slot.anim, [symbol]));
      setBoard((b) => ({ ...b, lit: null }));
    },
    [pause, slot, sound, still],
  );

  const showSpin = useCallback(
    async (spin: SlotSpin, stake: number, free: boolean, starts: string | null = null) => {
      const plan = planSpin(game, spin.grid, { free, still });
      const mine = round.current;
      const at = (ms: number, act: () => void) => later(ms, () => round.current === mine && !skipping.current && act());
      setArming(false);
      setBoard((b) => ({ id: b.id + 1, grid: spin.grid, plan, wins: [], held: null, tide: null, lit: null, snap: skipping.current }));
      if (!skipping.current && !still) {
        let row = 0;
        plan.stops.forEach((ms, reel) => {
          const n = plan.hits[reel]!;
          at(ms, () => {
            sound(`slot_stop_${Math.min(5, reel + 1)}` as SfxKey);
            haptic(n ? "medium" : "light");
          });
          if (n) at(ms + 60, () => sound("slot_scatter_chime", chimeRate(n)));
          // One roll under all tense reels, higher with every one of them.
          if (plan.tense[reel]) {
            const rate = 1 + 0.12 * row++;
            at(plan.stops[reel - 1]! + 80, () => void playLoop("slot_anticipation", 0.7, rate));
          }
        });
        if (plan.chasing.length) at(plan.stops[plan.tense.lastIndexOf(true)]!, () => void stopLoop("slot_anticipation"));
      }
      await pause(plan.end);
      if (skipping.current) setBoard((b) => ({ ...b, snap: true }));
      if (!free) void stopLoop("slot_spin_loop");
      if (starts) await celebrate(starts); // what everybody waited for comes before any line
      if (spin.wins.length) {
        setBoard((b) => ({ ...b, wins: spin.wins }));
        sound(spinSound(spin, stake));
      }
    },
    [celebrate, game, later, pause, sound, still],
  );

  const present = useCallback(
    async (r: SlotRound) => {
      let shown = r.base.win;
      const first = game.features.find((k) => r[k]);
      await showSpin(r.base, r.bet, false, first ? game[first]!.symbol : null);
      count(shown, countMs(shown, r.bet));
      const best = [...r.base.wins].sort((a, b) => b.win - a.win)[0];
      if (best) setBanner({ message: `${best.count} × ${symbolName(slot, best.symbol)}`, sub: r.base.wins.length > 1 ? `${r.base.wins.length} winning lines` : `Line ${best.line.replace(/\D/g, "")}`, tone: r.base.win > r.bet ? "win" : "neutral" });
      if (r.free || r.hold || r.tide) await pause(best ? 1500 : 200);

      const announce = async (kind: FeatureKind, symbol: string, c: CardState) => {
        if (kind === first) setBoard((b) => ({ ...b, wins: [] }));
        else await celebrate(symbol);
        setFeature(kind);
        setBanner({ message: c.title, sub: null, tone: "feature" });
        await showCard(c, 5000);
      };
      const sumUp = (title: string, amount: number, sub: string | null) => {
        sound(amount > r.bet * 10 ? "slot_win_big" : amount > r.bet ? "slot_win_medium" : "slot_returned");
        return showCard({ title, amount, sub, button: "Continue" }, 4500);
      };

      for (const kind of game.features) {
        if (kind === "free" && r.free) {
          const { spins, win: paid } = r.free;
          const times = game.free!.wildMultiplier;
          await announce("free", game.free!.symbol, { title: `${spins.length} free games`, sub: times > 1 ? `Every win with a wild pays ×${times}` : null, button: "Start" });
          sound("slot_fg_intro");
          if (!skipping.current) void playLoop("slot_fg_loop", 0.35);
          for (const [i, spin] of spins.entries()) {
            setCounting({ counter: `Free game ${i + 1} of ${spins.length}`, note: times > 1 ? `Wild wins ×${times}` : null });
            await showSpin(spin, r.bet, true);
            shown += spin.win;
            count(shown, 500);
            await pause(spin.win ? 1400 : 260);
          }
          void stopLoop("slot_fg_loop", 300);
          await sumUp(paid ? "Free games paid" : "Free games over", paid, paid ? null : "No win this time");
        }
        if (kind === "hold" && r.hold) {
          const { start, respins, win: paid } = r.hold;
          const full = game.hold!.respins;
          const left = (n: number) => setCounting({ counter: n === 1 ? "1 respin left" : n === 0 ? "Last respin" : `${n} respins left` });
          await announce("hold", game.hold!.symbol, { title: "Lock and respin", sub: `Every new prize sets the respins back to ${full}`, button: "Start" });
          setBoard((b) => ({ ...b, held: start }));
          shown += start.reduce((a, p) => a + p.win, 0);
          count(shown, 600);
          left(full);
          await pause(1000);
          let n: number = full;
          let rung = 0; // each prize rings higher than the last
          for (const [turn, landed] of respins.entries()) {
            // The open cells spin and stop reel by reel; the last respin takes a little longer.
            const slow = n === 1;
            left(n - 1);
            for (let reel = 0; reel < game.reels.length; reel++) {
              if (!still) setBoard((b) => ({ ...b, respin: { turn, stopped: reel } }));
              await pause(still ? 50 : reel ? (slow ? 170 : 110) : slow ? 900 : 600);
              const down = landed.filter((p) => p.reel === reel);
              if (!down.length) continue;
              setBoard((b) => ({ ...b, held: [...(b.held ?? []), ...down] }));
              shown += down.reduce((a, p) => a + p.win, 0);
              count(shown, 300);
              const top = down.find((p) => prizes.some((x) => x.symbol === p.symbol));
              sound(top ? "slot_win_medium" : "slot_coin", top ? 1 : chimeRate(++rung));
              haptic(top ? "heavy" : "medium");
              setHit(top?.symbol ?? null);
              await pause(top ? 900 : 220);
            }
            setBoard((b) => ({ ...b, respin: null }));
            setHit(null);
            n = landed.length ? full : n - 1;
            left(n);
            await pause(still ? 100 : 280);
          }
          await pause(500);
          await sumUp("Lock and respin paid", paid, null);
        }
        if (kind === "tide" && r.tide) {
          const { start, waves, win: paid } = r.tide;
          const before = shown;
          const chest = { coins: 0, multiplier: 1, fixed: 0 };
          await announce("tide", game.tide!.symbol, { title: "Rising Tide", sub: `${waves.length} waves wash coins into your chest. Each pearl adds 1 to its multiplier.`, button: "Start" });
          const collect = async (wave: number, items: TideItem[], counter: string) => {
            for (const [i, p] of items.entries()) {
              setBoard((b) => ({ ...b, tide: { wave, items, taken: i + 1 } }));
              if (p.kind === "coin") chest.coins += p.win;
              else if (p.kind === "fixed") chest.fixed += p.win;
              else chest.multiplier += game.tide!.prizes.find((x) => x.symbol === p.symbol)!.value;
              if (p.kind === "fixed") {
                setHit(p.symbol);
                haptic("heavy");
              }
              sound(p.kind === "coin" ? "slot_coin" : p.kind === "pearl" ? "slot_pearl" : "slot_win_big");
              setCounting({ counter, chest: { ...chest } });
              shown = before + chest.coins * chest.multiplier + chest.fixed;
              count(shown, 220);
              await pause(p.kind === "coin" ? (wave ? 300 : 210) : p.kind === "pearl" ? 700 : 1600);
              setHit(null);
            }
          };
          setCounting({ counter: "Your coins", chest: { ...chest } });
          setBoard((b) => ({ ...b, tide: { wave: 0, items: start, taken: 0 } }));
          await pause(700);
          await collect(0, start, "Your coins");
          for (const [i, washed] of waves.entries()) {
            const counter = `Wave ${i + 1} of ${waves.length}`;
            const rank = { coin: 0, fixed: 1, pearl: 2 };
            const items = [...washed].sort((a, b) => rank[a.kind] - rank[b.kind]);
            await pause(280);
            setCounting({ counter, chest: { ...chest } });
            setBoard((b) => ({ ...b, tide: { wave: i + 1, items: [], taken: 0 } }));
            if (!still) sound("slot_wave");
            await pause(still ? 120 : WAVE.rise);
            setBoard((b) => ({ ...b, tide: { wave: i + 1, items, taken: 0 } }));
            await pause(still ? 300 : WAVE.fall + 160);
            await collect(i + 1, items, counter);
          }
          await pause(500);
          await sumUp("The chest pays", paid, `${formatCoins(r.tide.chest)} coins × ${r.tide.multiplier}${r.tide.fixed ? ` + ${formatCoins(r.tide.fixed)} in prizes` : ""}`);
        }
      }
      if (r.free || r.hold || r.tide) {
        setFeature(null);
        setCounting(null);
        setBoard((b) => ({ id: b.id + 1, grid: r.base.grid, plan: b.plan, wins: r.base.wins, held: null, tide: null, lit: null, snap: true }));
        setBanner({ message: "Total win", sub: r.total < r.uncapped ? `Stopped at the ${formatCoins(game.maxWinX)}× maximum` : null, tone: r.total > r.bet ? "win" : "neutral" });
        setWin({ to: r.total, ms: 0 });
      } else {
        if (r.total !== shown) setWin({ to: r.total, ms: 0 });
        // Let a big win play out on the reels before its title covers them.
        if (classifyWin(r.total - r.bet, r.bet) === "big") await pause(countMs(r.total, r.bet));
      }
    },
    [celebrate, count, game, pause, prizes, showCard, showSpin, slot, sound, still],
  );

  const starting = useRef<() => unknown>(() => {});
  const playWhenReady = usePlayWhenReady(table.sessionState, !!session && !stale, () => starting.current());
  const start = useCallback(async () => {
    if (busy) return;
    if (bet > table.balance) {
      haptic("warning");
      table.warn("Not enough coins for that bet.");
      return openBuy();
    }
    if (!session || stale) { playWhenReady(); return void table.startSession(); }
    const startedAt = Date.now();
    rules.current = session.configHash;
    skipping.current = false;
    round.current++;
    setBusy(true);
    setArming(true);
    setLast(null);
    setWin(null);
    setBanner(IDLE);
    setBoard((b) => ({ ...b, wins: [], held: null, tide: null, lit: null }));
    haptic("medium");
    if (!still) void playLoop("slot_spin_loop", 0.3);
    const stake = [{ amount: bet }];
    const r = await table.play(stake, bet);
    if (!r) {
      void stopLoop("slot_spin_loop");
      setArming(false);
      return setBusy(false);
    }
    await present(r.round);
    setLast({ net: r.netProfit, wagered: r.totalWagered, returned: r.totalReturn });
    if (r.totalReturn === 0) setBanner({ message: "No win this time", sub: null, tone: "idle" });
    table.reveal(r, stake, slot.title);
    later(table.holdFor(startedAt, Math.max(0, startedAt + FEEL.minCycle - Date.now())), () => setBusy(false));
  }, [busy, bet, table, openBuy, session, stale, present, later, slot.title, still, playWhenReady]);
  starting.current = start;

  // Only a big win stops the game; anything smaller is celebrated on the reels.
  const big = table.overlay?.tier === "big" ? table.overlay : null;
  useEffect(() => {
    if (table.overlay && !big) dismissOverlay();
  }, [table.overlay, big, dismissOverlay]);

  // The space bar spins, unless a button has the focus: then it presses that button.
  const press = useRef<() => void>(() => undefined);
  press.current = () => {
    if (card) next();
    else if (!busy && !sheet && !big && table.sessionState !== "loading") void start();
  };
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || (document.activeElement && document.activeElement !== document.body)) return;
      e.preventDefault();
      press.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const header = <GameHeader title={slot.title} subtitle={`${game.lines.length} lines · pays back ${(slot.rtp * 100).toFixed(1)}%`} balance={table.isAuthenticated ? table.shownBalance : 0} onAddCoins={openBuy} onInfo={() => setSheet("rules")} />;
  if (!table.isAuthenticated) {
    return (
      <Screen edges={["top", "bottom"]} header={header}>
        <View style={styles.center}>
          <EmptyState icon="wallet-outline" title="Sign in to play" body={`Connect a wallet to play ${slot.title}.`} cta={{ label: "Connect wallet", onPress: openConnect, testID: "studio-connect" }} />
        </View>
      </Screen>
    );
  }

  // From the top: the prizes, the name (or what a feature counts), the reels.
  const tight = size.height < 330;
  const prizeRows = !prizes.length ? 0 : prizes.length > 2 && (size.width / prizes.length < 96 || (size.height > size.width && !tight)) ? 2 : 1;
  const barHeight = tight ? 28 : 46;
  const above = (tight ? 28 : 36) * prizeRows + (prizeRows === 2 ? 4 : 0) + barHeight + 6 * (prizeRows ? 2 : 1);
  const cell = Math.floor(Math.min((Math.min(size.width, 1060) - 2 * FRAME - 6) / game.reels.length, (size.height - above - 2 * FRAME - 10) / game.rows));
  const shape = width > height ? "16x9" : "9x16";
  const scene = [...(feature ? [`background_${SCENES[feature]}_${shape}`] : []), `background_${shape}`].find((a) => slot.art[a]);
  const frame = slot.palette.accent ?? palette.gold;

  // A wide window has room for the result and the fairness check beside the buttons, which leaves the reels more height.
  const oneRow = isDesktop && !sideways;
  const result = (
    <View style={styles.result} accessibilityLiveRegion="polite">
      {last ? <NetLine {...last} testID="studio-net" /> : null}
    </View>
  );
  const fairness = <FairnessBadge state={table.fairState} onPress={() => setSheet("fair")} testID="studio-fairness" />;

  return (
    <Screen
      edges={["top", "bottom"]}
      maxWidth={1240}
      contentStyle={sideways ? { ...styles.content, ...styles.sideways } : styles.content}
      header={header}
      backdrop={scene ? <Scenery slot={slot} asset={scene} width={width} height={height} still={still} /> : undefined}
      overlay={card ? <FeatureCard card={card} colors={[slot.palette.surface ?? "#123A52", slot.palette.background ?? "#071826"]} onNext={next} still={still} /> : null}
    >
      <View style={styles.stage} onLayout={(e: LayoutChangeEvent) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} testID="studio-root">
        {cell > 0 ? (
          <>
            {prizeRows ? <PrizeRow prizes={prizes} bet={bet} rows={prizeRows} small={tight} hit={hit} still={still} /> : null}
            <FeatureBar slot={slot} state={counting} height={barHeight} still={still} />
            <SlotBoard slot={slot} game={game} board={board} cell={cell} still={still} arming={arming} frame={frame} background={`${slot.palette.background ?? "#0A1020"}D0`} />
          </>
        ) : null}
      </View>

      <View style={sideways ? styles.side : styles.below}>
        <WinBanner bet={bet} win={winShown} message={banner.message} sub={banner.sub} tone={banner.tone} />
        {oneRow ? null : result}
        <View style={[styles.controls, oneRow && styles.controlsWide]}>
          {oneRow ? <View style={styles.wing}>{fairness}</View> : null}
          <RoundToggle icon="play-skip-forward" label="Skip" active={false} disabled={!busy || arming} onPress={skip} testID="studio-skip" />
          <BetStepper levels={bets} level={bet} onChange={setBet} amount={(b) => b} disabled={busy} />
          <SpinButton size={sideways ? 76 : 92} label="Spin" disabled={busy || table.sessionState === "loading"} onPress={() => void start()} accessibilityLabel={`Spin for ${bet} coins`} />
          {oneRow ? <View style={styles.wing}>{result}</View> : null}
        </View>
        {oneRow ? null : <View style={styles.foot}>{fairness}</View>}
      </View>
      <Toast message={table.toast?.message ?? null} tone={table.toast?.tone} onHide={table.hideToast} />
      {table.rgNotice}

      {big ? <WinOverlay visible {...big} headline={bigWinTitle(big.amount / (last?.wagered ?? bet))} onDismiss={dismissOverlay} /> : null}
      <FairRoundSheet
        visible={sheet === "fair"}
        onClose={() => setSheet(null)}
        fair={table.fair}
        nextHash={session?.serverSeedHash ?? null}
        outcome={last ? `${formatCoins(last.returned)} coins back on a ${formatCoins(last.wagered)} coin spin` : ""}
        formula={`Every reel stop and prize = HMAC-SHA256(serverSeed, "clientSeed:nonce:slot:what:round"). The rules used have the fingerprint ${slot.configHash.slice(0, 18)}…, shown with the commitment.`}
        testID="studio-fair-sheet"
      />
      <Rules slot={slot} bet={bet} visible={sheet === "rules"} onClose={() => setSheet(null)} />
    </Screen>
  );
}

function Rules({ slot, bet, visible, onClose }: { slot: SlotDetail; bet: number; visible: boolean; onClose: () => void }) {
  const { game, math } = slot;
  const level = game.bets.find((b) => b.credits === bet)!;
  const often = (p: number) => `about 1 in ${Math.round(1 / p).toLocaleString("en-US")} spins`;
  return (
    <Sheet visible={visible} onClose={onClose} title={slot.title} subtitle={`Pays back ${(math.rtp * 100).toFixed(2)}% in the long run`} testID="studio-rules">
      <ScrollView style={styles.rules} contentContainerStyle={{ gap: spacing.sm }}>
        <AppText variant="bodySmall">
          Matching symbols pay from the left on {game.lines.length} fixed lines. Only the best win on each line counts.
          {game.wild ? ` ${symbolName(slot, game.wild)} stands in for every symbol listed below.` : ""} Amounts are for a {formatCoins(bet)} coin spin.
        </AppText>
        {game.pays.map((p) => (
          <View key={p.symbol} style={styles.pay}>
            <SlotSymbol slot={slot} symbol={p.symbol} size={40} />
            <View style={styles.flex}>
              <PayRow
                name={symbolName(slot, p.symbol)}
                how={Object.keys(p.awards).join(" / ") + " in a row"}
                pays={Object.values(p.awards).map((a) => formatCoins(a * level.multiplier)).join(" / ")}
              />
            </View>
          </View>
        ))}
        {game.free ? (
          <PayRow
            name={`${game.free.spins} free games`}
            how={`${game.free.min} or more ${symbolName(slot, game.free.symbol)} anywhere, ${often(math.freeChance)}${game.free.wildMultiplier > 1 ? `. Wins with a wild pay ×${game.free.wildMultiplier}` : ""}`}
            pays=""
          />
        ) : null}
        {game.hold ? (
          <PayRow
            name="Lock and respin"
            how={`${game.hold.min} or more ${symbolName(slot, game.hold.symbol)} anywhere, ${often(math.holdChance)}. They lock and turn into prizes. New prizes reset the ${game.hold.respins} respins.`}
            pays=""
          />
        ) : null}
        {game.hold?.prizes.filter((p) => p.jackpot && p.weight > 0).map((p) => <PayRow key={p.symbol} name={`${p.symbol[0]}${p.symbol.slice(1).toLowerCase()} prize`} how="Fixed, only in lock and respin" pays={formatCoins(p.x * bet)} />)}
        {game.tide ? (
          <PayRow
            name="Rising Tide"
            how={`${game.tide.min} or more ${symbolName(slot, game.tide.symbol)} anywhere, ${often(math.tideChance)}. Those coins go into a chest, then ${game.tide.waves} waves wash in more. Each pearl adds 1 to the chest's multiplier. There are always ${game.tide.waves} waves.`}
            pays=""
          />
        ) : null}
        {game.tide?.prizes.filter((p) => p.kind === "fixed" && p.weight > 0).map((p) => <PayRow key={p.symbol} name={`${p.symbol[0]}${p.symbol.slice(1).toLowerCase()} prize`} how={`Fixed, only in Rising Tide, not multiplied. ${often(math.tidePrizes[p.symbol]!).replace("about", "About")}`} pays={formatCoins(p.value * bet)} />)}
        <AppText variant="caption">One spin pays at most {formatCoins(game.maxWinX * bet)} coins.</AppText>
        <AppText variant="overline">Lines</AppText>
        <View style={styles.lines}>
          {game.lines.map((l) => (
            <View key={l.id} style={styles.line} accessibilityLabel={`Line ${l.id}: rows ${l.rows.map((r) => r + 1).join(", ")}`}>
              {Array.from({ length: game.rows }, (_, row) => (
                <View key={row} style={styles.lineRow}>
                  {l.rows.map((r, reel) => (
                    <View key={reel} style={[styles.dot, r === row && styles.dotOn]} />
                  ))}
                </View>
              ))}
            </View>
          ))}
        </View>
        <Button label="Close" variant="ghost" onPress={onClose} />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { gap: spacing.sm, paddingBottom: spacing.sm },
  sideways: { flexDirection: "row", gap: spacing.md },
  side: { width: 330, justifyContent: "center", gap: spacing.sm },
  below: { gap: spacing.sm },
  stage: { flex: 1, minHeight: 180, alignItems: "center", justifyContent: "center", gap: 6 },
  result: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  controlsWide: { justifyContent: "center", gap: spacing.xl },
  wing: { flex: 1, alignItems: "center" },
  foot: { alignItems: "center" },
  rules: { maxHeight: 520 },
  pay: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lines: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s12 },
  line: { gap: 2 },
  lineRow: { flexDirection: "row", gap: 2 },
  dot: { width: 8, height: 8, borderRadius: 2, backgroundColor: palette.surfaceHi },
  dotOn: { backgroundColor: palette.gold },
});
