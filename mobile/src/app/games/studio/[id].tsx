import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { AppText, Button, EmptyState, FairnessBadge, GameHeader, Screen, Sheet, Toast, haptic } from "@/components/ui";
import { BetStepper, RoundToggle, SpinButton, WinBanner, type BannerTone } from "@/components/slot/Controls";
import { Art, SlotSymbol, symbolName } from "@/components/studioslot/SlotArt";
import { SlotBoard, spinTime, type Board } from "@/components/studioslot/SlotBoard";
import { FairRoundSheet, NetLine, PayRow } from "@/components/table/TableParts";
import { useOneShotTable } from "@/components/table/useOneShotTable";
import { useLayout } from "@/components/layout/useLayout";
import { WinOverlay } from "@/components/WinOverlay";
import { formatCoins } from "@/config/brand";
import { playSound } from "@/services/soundService";
import type { SlotRound, SlotSpin } from "@/services/slotGameEngine";
import { getSlot, slotApiFor, verifySlot, type SlotBet, type SlotDetail, type SlotResult, type SlotSession } from "@/services/slotGames";
import { useSettingsStore } from "@/stores/settingsStore";
import { useUiStore } from "@/stores/uiStore";
import { palette, radius, spacing } from "@/theme";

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

function StudioSlot({ slot, reload }: { slot: SlotDetail; reload: () => void }) {
  const { game } = slot;
  const api = useMemo(() => slotApiFor(slot.id), [slot.id]);
  const rules = useRef<string | undefined>(undefined); // fingerprint shown before the bet
  const verify = useCallback((r: SlotResult, bets: SlotBet[]) => verifySlot(slot, rules.current, r, bets), [slot]);
  const table = useOneShotTable<SlotBet, SlotResult>({ api, sounds: "slot", verify });
  const { later } = table;
  const session = table.session as SlotSession | null;
  const still = useSettingsStore((s) => s.reduceMotion);
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);
  const { isDesktop, width, height } = useLayout();
  const sideways = width > height && height < 560; // a phone on its side: controls beside the reels

  const bets = game.bets.map((b) => b.credits);
  const [bet, setBet] = useState(bets[0]!);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner>(IDLE);
  const [win, setWin] = useState<number | null>(null);
  const [feature, setFeature] = useState<"free" | "hold" | null>(null);
  const [counter, setCounter] = useState<string | null>(null);
  const [last, setLast] = useState<{ net: number; wagered: number; returned: number } | null>(null);
  const [sheet, setSheet] = useState<"fair" | "rules" | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [board, setBoard] = useState<Board>(() => ({ id: 0, grid: Array.from({ length: game.rows }, (_, row) => game.reels.map((r) => r.symbols[(row * 3 + 1) % r.symbols.length]!)), wins: [], held: null }));

  // The server restarted with different rules: read them again rather than play under the old ones.
  const stale = !!session?.configHash && session.configHash !== slot.configHash;
  useEffect(() => {
    if (stale) reload();
  }, [stale, reload]);

  // A pause that Skip can end early. Nothing resolves after the screen is gone.
  const skipping = useRef(false);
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
  const skip = useCallback(() => {
    skipping.current = true;
    wake.current?.();
  }, []);

  const showSpin = useCallback(
    async (spin: SlotSpin, fast: boolean) => {
      setBoard((b) => ({ id: b.id + 1, grid: spin.grid, wins: [], held: null }));
      if (!skipping.current) void playSound("slot_stop_1");
      await pause(still ? 60 : spinTime(game.reels.length, fast));
      if (spin.wins.length) {
        setBoard((b) => ({ ...b, wins: spin.wins }));
        if (!skipping.current) void playSound("slot_win_small");
      }
    },
    [game.reels.length, pause, still],
  );

  const present = useCallback(
    async (round: SlotRound) => {
      let shown = round.base.win;
      await showSpin(round.base, false);
      setWin(shown);
      const best = [...round.base.wins].sort((a, b) => b.win - a.win)[0];
      if (best) setBanner({ message: `${best.count} × ${symbolName(slot, best.symbol)}`, sub: round.base.wins.length > 1 ? `${round.base.wins.length} winning lines` : `Line ${best.line.replace(/\D/g, "")}`, tone: round.base.win > round.bet ? "win" : "neutral" });
      const more = round.free || round.hold;
      if (more) await pause(best ? 1100 : 500);
      for (const kind of game.features) {
        if (kind === "free" && round.free) {
          setFeature("free");
          haptic("heavy");
          void playSound("slot_fg_intro");
          setBanner({ message: `${round.free.spins.length} free games`, sub: game.free!.wildMultiplier > 1 ? `Wins with a wild pay ×${game.free!.wildMultiplier}` : null, tone: "feature" });
          await pause(1700);
          for (const [i, spin] of round.free.spins.entries()) {
            setCounter(`Free game ${i + 1} of ${round.free.spins.length}`);
            await showSpin(spin, true);
            shown += spin.win;
            setWin(shown);
            await pause(spin.win ? 850 : 250);
          }
          setBanner({ message: "Free games", sub: `Paid ${formatCoins(round.free.win)} coins`, tone: round.free.win ? "win" : "neutral" });
          await pause(1200);
        }
        if (kind === "hold" && round.hold) {
          setFeature("hold");
          haptic("heavy");
          void playSound("slot_gong");
          setBoard((b) => ({ id: b.id + 1, grid: round.base.grid, wins: [], held: round.hold!.start }));
          setBanner({ message: "Hold and spin", sub: `Every new prize resets the respins to ${game.hold!.respins}`, tone: "feature" });
          shown += round.hold.start.reduce((a, p) => a + p.win, 0);
          setWin(shown);
          setCounter(`${game.hold!.respins} respins left`);
          await pause(1700);
          let left = game.hold!.respins;
          for (const landed of round.hold.respins) {
            left = landed.length ? game.hold!.respins : left - 1;
            await pause(still ? 250 : 550);
            if (landed.length) {
              setBoard((b) => ({ ...b, held: [...(b.held ?? []), ...landed] }));
              shown += landed.reduce((a, p) => a + p.win, 0);
              setWin(shown);
              if (!skipping.current) void playSound("slot_scatter_chime");
            }
            setCounter(left === 1 ? "1 respin left" : `${left} respins left`);
          }
          setBanner({ message: "Hold and spin", sub: `Paid ${formatCoins(round.hold.win)} coins`, tone: "win" });
          await pause(1200);
        }
      }
      setFeature(null);
      setCounter(null);
      setWin(round.total);
    },
    [game, pause, showSpin, slot, still],
  );

  const start = useCallback(async () => {
    if (busy) return;
    if (bet > table.balance) {
      haptic("warning");
      table.warn("Not enough coins for that bet.");
      return openBuy();
    }
    if (!session || stale) return void table.startSession();
    const startedAt = Date.now();
    rules.current = session.configHash;
    skipping.current = false;
    setBusy(true);
    setLast(null);
    setWin(null);
    setBanner(IDLE);
    setBoard((b) => ({ ...b, wins: [], held: null }));
    haptic("medium");
    const stake = [{ amount: bet }];
    const r = await table.play(stake, bet);
    if (!r) return setBusy(false);
    await present(r.round);
    later(table.holdFor(startedAt, 0), () => {
      setLast({ net: r.netProfit, wagered: r.totalWagered, returned: r.totalReturn });
      if (r.totalReturn === 0) setBanner({ message: "No win this time", sub: null, tone: "idle" });
      table.reveal(r, stake, slot.title);
      setBusy(false);
    });
  }, [busy, bet, table, openBuy, session, stale, present, later, slot.title]);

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

  const cell = Math.floor(Math.min((Math.min(size.width, 900) - 20) / game.reels.length, (size.height - 20) / game.rows));
  const shape = size.width > size.height ? "16x9" : "9x16";
  const scene = [`background_${feature === "free" ? "free_games" : feature === "hold" ? "hold_and_spin" : "none"}_${shape}`, `background_${shape}`].find((a) => slot.art[a]);
  const frame = slot.palette.accent ?? palette.gold;

  return (
    <Screen edges={["top", "bottom"]} maxWidth={1240} contentStyle={sideways ? { ...styles.content, ...styles.sideways } : styles.content} header={header}>
      <View style={styles.stage} onLayout={(e: LayoutChangeEvent) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} testID="studio-root">
        {scene && size.width > 0 ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Art key={scene} slot={slot} asset={scene} width={size.width} height={size.height} cover />
          </View>
        ) : null}
        {cell > 0 ? (
          <View style={[styles.frame, { borderColor: frame, backgroundColor: `${slot.palette.background ?? "#0A1020"}D0` }]}>
            <SlotBoard slot={slot} game={game} board={board} cell={cell} fast={feature === "free"} still={still} />
          </View>
        ) : null}
        {counter ? (
          <View style={styles.counter}>
            <AppText variant="bodyStrong" accessibilityLiveRegion="polite" testID="studio-counter">
              {counter}
            </AppText>
          </View>
        ) : null}
      </View>

      <View style={sideways ? styles.side : styles.below}>
        <WinBanner bet={bet} win={win} message={banner.message} sub={banner.sub} tone={banner.tone} />
        <View style={styles.result} accessibilityLiveRegion="polite">
          {last ? <NetLine {...last} testID="studio-net" /> : null}
        </View>
        <View style={[styles.controls, isDesktop && styles.controlsWide]}>
          <RoundToggle icon="play-skip-forward" label="Skip" active={false} disabled={!busy || table.sessionState === "loading" && win === null} onPress={skip} testID="studio-skip" />
          <BetStepper levels={bets} level={bet} onChange={setBet} amount={(b) => b} disabled={busy} />
          <SpinButton size={sideways ? 76 : 92} label="Spin" disabled={busy || table.sessionState === "loading"} onPress={() => void start()} accessibilityLabel={`Spin for ${bet} coins`} />
        </View>
        <View style={styles.foot}>
          <FairnessBadge state={table.fairState} onPress={() => setSheet("fair")} testID="studio-fairness" />
        </View>
      </View>
      <Toast message={table.toast?.message ?? null} tone={table.toast?.tone} onHide={table.hideToast} />
      {table.rgNotice}

      {table.overlay ? <WinOverlay visible {...table.overlay} onDismiss={table.dismissOverlay} /> : null}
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
  const often = (p: number) => `about 1 in ${Math.round(1 / p)} spins`;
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
            name="Hold and spin"
            how={`${game.hold.min} or more ${symbolName(slot, game.hold.symbol)} anywhere, ${often(math.holdChance)}. They lock and turn into prizes. New prizes reset the ${game.hold.respins} respins.`}
            pays=""
          />
        ) : null}
        {game.hold?.prizes.filter((p) => p.jackpot && p.weight > 0).map((p) => <PayRow key={p.symbol} name={`${p.symbol[0]}${p.symbol.slice(1).toLowerCase()} prize`} how="Fixed, only in hold and spin" pays={formatCoins(p.x * bet)} />)}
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
  stage: { flex: 1, minHeight: 180, alignItems: "center", justifyContent: "center", borderRadius: radius.lg, overflow: "hidden" },
  frame: { borderWidth: 3, borderRadius: radius.md, padding: 2, overflow: "hidden" },
  counter: { position: "absolute", top: spacing.sm, backgroundColor: "rgba(4,10,20,0.85)", borderRadius: radius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  result: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  controlsWide: { justifyContent: "center", gap: spacing.xl },
  foot: { alignItems: "center" },
  rules: { maxHeight: 520 },
  pay: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lines: { flexDirection: "row", flexWrap: "wrap", gap: spacing.s12 },
  line: { gap: 2 },
  lineRow: { flexDirection: "row", gap: 2 },
  dot: { width: 8, height: 8, borderRadius: 2, backgroundColor: palette.surfaceHi },
  dotOn: { backgroundColor: palette.gold },
});
