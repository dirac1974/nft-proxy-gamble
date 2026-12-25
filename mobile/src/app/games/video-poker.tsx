import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";
import { fonts, spacing } from "@/theme";
import { Picture, usePictures } from "@/components/art/Picture";
import { AppText, Button, CARD_RATIO, EmptyState, FairnessBadge, PlayingCard, Toast, haptic } from "@/components/ui";
import { CARD_PICTURES } from "@/components/ui/PlayingCard";
import { FairRoundSheet } from "@/components/table/TableParts";
import { CabinetButton } from "@/components/videopoker/CabinetButton";
import { ControlDeck } from "@/components/videopoker/ControlDeck";
import { MeterBar } from "@/components/videopoker/MeterBar";
import { MiniHands, type MiniHand } from "@/components/videopoker/MiniHands";
import { PaysSheet } from "@/components/videopoker/PaysSheet";
import { PAYTABLE_MIN_ROW, PaytableGrid } from "@/components/videopoker/PaytableGrid";
import { PokerMenu } from "@/components/videopoker/PokerMenu";
import { ReelWindow, reelCard } from "@/components/videopoker/ReelWindow";
import { cab, cabText, cabTiming } from "@/components/videopoker/cabinet";
import { usePokerHand } from "@/components/videopoker/usePokerHand";
import { WinOverlay } from "@/components/WinOverlay";
import { gameApi } from "@/services/api";
import { spokenCard } from "@/services/cards";
import { playBetBeep, preloadGroup } from "@/services/soundService";
import { coinValuesFor, fitBet, percent, returnOf, stakeOf, tableName } from "@/services/videoPoker/bets";
import { evaluate, gameOf, modeOf, tableOf, winningCards, type Play } from "@/services/videoPoker/engine";
import { useGameStore } from "@/stores/gameStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useUiStore } from "@/stores/uiStore";

const SIDE = spacing.s12;
const GAP = spacing.sm;
const FIVE = [0, 1, 2, 3, 4];
const MAX_W = 1240;

export default function VideoPokerScreen() {
  usePictures(CARD_PICTURES);
  useEffect(() => void preloadGroup("videopoker"), []);
  const qc = useQueryClient();
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const { poker: chosen, setPoker, setBalance } = useGameStore();
  const { data: tables } = useQuery({ queryKey: ["poker-tables"], queryFn: gameApi.tables, staleTime: 5_000, refetchInterval: 60_000 });
  const p = usePokerHand();
  const { phase, hand, result, holds, resume } = p;
  const [view, setView] = useState<"menu" | "play">("menu");
  const [pays, setPays] = useState(false);
  const [fairOpen, setFairOpen] = useState(false);
  const [showUsd, setShowUsd] = useState(false);
  const { width: winW, height: winH } = useWindowDimensions();
  const [body, setBody] = useState({ w: 0, h: 0 });
  useEffect(() => setBalance(p.credit), [p.credit, setBalance]);

  // A hand dealt before the app was closed is waiting: go back to it.
  const looked = useRef(false);
  useEffect(() => {
    if (!p.isAuthenticated || looked.current) return;
    looked.current = true;
    gameApi.open().then((open) => {
      if (!open) return;
      const { table: _table, ...bet } = open.bet;
      setPoker(bet);
      resume(open);
      setView("play");
      p.warn("Here is the hand you had not finished. Its bet is already paid.");
    }).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.isAuthenticated]);

  // The hand on the table decides, also when it is one from another tab that turned up in place of the one asked for.
  useEffect(() => {
    if (!hand) return;
    const { table: _table, ...b } = hand.bet;
    if (JSON.stringify(fitBet({ ...chosen, ...b })) !== JSON.stringify(chosen)) setPoker(b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand]);
  const game = gameOf(hand && phase !== "idle" ? hand.bet.game : chosen.game)!;
  const inHand = phase === "dealt" || phase === "drawing";
  // A hand is shown by the table it was dealt under, whatever the house has changed since.
  const table = tableOf(game, hand && hand.bet.game === game.id ? hand.bet.table : (tables?.[game.id]?.table ?? game.start))!;
  const bet: Play = useMemo(() => (hand && phase !== "idle" ? hand.bet : { ...chosen, table: table.id }), [hand, phase, chosen, table.id]);
  const mode = modeOf(bet.mode)!;
  const stake = stakeOf(bet);
  const locked = inHand || phase === "dealing";

  const { data: waiting } = useQuery({
    queryKey: ["poker-carry", bet.game, bet.lines, bet.coinValue],
    queryFn: () => gameApi.carry(bet),
    enabled: p.isAuthenticated && view === "play" && bet.mode === "carry" && !locked && phase !== "drawn",
    staleTime: Infinity,
    gcTime: 0,
  });

  // ---- Actions ----
  const change = (b: Partial<typeof chosen>) => { if (locked) return; p.reset(); setPoker(b); };
  const next = <T,>(xs: readonly T[], x: T) => xs[(xs.indexOf(x) + 1) % xs.length]!;
  const dealWith = async (b: Play) => {
    const outcome = await p.deal(b);
    if (outcome === "tables") void qc.invalidateQueries({ queryKey: ["poker-tables"] });
  };
  const primary = () => {
    if (phase === "dealt") return void p.draw();
    if (phase === "drawn" && !p.done) return p.skip();
    if (p.busy || p.cooling) return;
    // The table on screen. If the house has changed it since, the server refuses and the new pays appear.
    void dealWith({ ...chosen, table: table.id });
  };
  const betOne = () => {
    const coins = chosen.coins >= 5 ? 1 : chosen.coins + 1;
    void playBetBeep(coins);
    change({ coins });
  };
  const betMax = () => {
    if (chosen.coins !== 5) void playBetBeep(5);
    change({ coins: 5 });
    void dealWith({ ...fitBet({ ...chosen, coins: 5 }), table: table.id });
  };
  const back = () => {
    haptic("light");
    if (view === "play" && !locked) { p.reset(); setView("menu"); }
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  // Keys 1 to 5 hold, D deals and draws.
  const keys = useRef({ primary, toggle: p.toggleHold, on: false });
  keys.current = { primary, toggle: p.toggleHold, on: view === "play" && !pays && !fairOpen && !p.overlay && p.isAuthenticated };
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined" || !window.addEventListener) return;
    const down = (e: KeyboardEvent) => {
      if (!keys.current.on || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[1-5]$/.test(e.key)) keys.current.toggle(Number(e.key) - 1);
      else if (e.key.toLowerCase() === "d") keys.current.primary();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);

  // ---- What the cards show ----
  const reel = bet.mode === "reel";
  const dealt = hand?.dealtCards ?? null;
  const carry = bet.mode === "carry";
  const nowTimes = hand?.times ?? (carry ? waiting : undefined) ?? [];
  const mainFaces: (number | null)[] = result ? result.lines[0]!.cards : (dealt ?? FIVE.map(() => null));
  const revealedMain = p.shown >= 1;
  const row = (rank: string) => game.rows.findIndex((r) => r.code === rank);

  const minis = useMemo<MiniHand[]>(() => {
    const backs = FIVE.map(() => null);
    return Array.from({ length: reel ? 0 : bet.lines - 1 }, (_, k): MiniHand => {
      const i = k + 1, line = result?.lines[i];
      if (line && i < p.shown) {
        const ended = p.done && carry;
        return { cards: line.cards, times: ended ? line.next : line.times, forNext: ended, ...(line.win ? { win: line.win, label: game.rows[row(line.rank)]!.label, lit: winningCards(game, line.cards) } : {}) };
      }
      return { cards: dealt ? dealt.map((x, n) => (holds[n] ? x : null)) : backs, times: nowTimes[i] ?? 1 };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel, bet.lines, result, p.shown, p.done, carry, dealt, holds, game, nowTimes.join()]);

  const hits = useMemo(() => {
    if (!result) return undefined;
    const m = new Map<number, number>();
    for (const l of result.lines.slice(0, p.shown)) if (l.win) m.set(row(l.rank), (m.get(row(l.rank)) ?? 0) + 1);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, p.shown, game]);

  const made = useMemo(() => (dealt && !result ? evaluate(game, dealt) : -1), [dealt, result, game]);
  const [dealtShown, setDealtShown] = useState(false);
  useEffect(() => {
    setDealtShown(false);
    if (!dealt) return;
    const t = setTimeout(() => setDealtShown(true), reduceMotion ? 0 : cabTiming.dealStep * 5 + 200);
    return () => clearTimeout(t);
  }, [dealt, reduceMotion]);

  const lineWins = useMemo(
    () => (reel && result && p.shown ? result.lines.flatMap((l, line) => (l.win ? [{ line, lit: winningCards(game, l.cards) }] : [])) : []),
    [reel, result, p.shown, game],
  );
  const cells = useMemo<(number | null)[][]>(() => {
    if (result?.window) return result.window;
    const middle = dealt ?? FIVE.map(() => null);
    const outer = middle.map((x, i) => (holds[i] ? x : null));
    return [outer, middle, outer];
  }, [result, dealt, holds]);

  // ---- The line of text over the cards ----
  const boost = bet.mode === "times" && hand && hand.times[0]! > 1 ? hand.times[0]! : 1;
  let main = "", sub = "", white = false;
  if (result && p.shown > 0 && (p.done || p.win > 0 || bet.lines === 1)) {
    const back_ = p.done ? result.payout : p.win;
    const single = result.lines.length === 1 && result.payout > 0;
    if (!p.done) { main = single ? game.rows[row(result.lines[0]!.rank)]!.label : ""; sub = `Win ${p.win}`; }
    else if (back_ === 0) { main = "Game over"; sub = `No win · −${stake}`; white = true; }
    else if (back_ < stake) { main = `Returned ${back_} of ${stake}`; sub = `Net −${stake - back_}`; white = true; }
    else if (back_ === stake) { main = single ? game.rows[row(result.lines[0]!.rank)]!.label : `Returned ${back_}`; sub = "Your bet back"; white = true; }
    else { main = single ? game.rows[row(result.lines[0]!.rank)]!.label : `Win ${back_}`; sub = single ? `Win ${back_}` : `${result.lines.filter((l) => l.win).length} of ${result.lines.length} ${reel ? "lines" : "hands"} paid`; }
  } else if (inHand) {
    if (dealtShown && made >= 0) main = game.rows[made]!.label;
    else if (boost > 1) main = `${boost}× on every hand`;
    sub = boost > 1 && made >= 0 ? `${boost}× on every hand · keep the best cards` : reel ? "Tap the reels to keep" : "Tap the cards to keep";
    white = made < 0 && boost === 1;
  } else if (phase === "idle") {
    main = `Play ${stake} coin${stake === 1 ? "" : "s"}`;
    sub = bet.coins < 5 ? "Five coins a hand for the big royal" : `${bet.lines} ${reel ? "lines" : bet.lines === 1 ? "hand" : "hands"} of ${bet.coins + mode.extra} coins${bet.coinValue > 1 ? ` × ${bet.coinValue}` : ""}`;
    white = true;
  }
  const mainTimes = result && p.done && carry ? result.lines[0]!.next : (nowTimes[0] ?? 1);
  const mainNext = !!(result && p.done && carry);

  // ---- Sizes ----
  const height = body.h || winH - 60;
  const big = height > 900 ? 1.3 : 1; // a large monitor
  const width = Math.min(body.w || winW, MAX_W * big) - SIDE * 2;
  const wide = winW >= 560 && winW > winH;
  const short = height < 430;
  const n = bet.lines;
  const paysW = wide ? Math.min(460 * big, width * (short && n >= 50 ? 0.3 : 0.38)) : width;
  const playW = wide ? width - paysW - SIDE : width;
  const rows = game.rows.length;
  const single = n === 1;
  const columns = wide || single ? 1 : 2;
  const paysRows = Math.ceil(rows / columns);
  const fixed = 44 + (short ? 46 : 58) + GAP * 2; // meters, buttons
  const playH0 = height - fixed - spacing.sm;
  const HOLD = short ? 0 : 28 + GAP, TEXT = short ? 34 : 44, FAIR = short ? 0 : 28;
  const paysRow = wide ? Math.min(paysW < 340 ? 26 : 34 * big, Math.floor((playH0 - 4) / rows)) : single ? Math.max(PAYTABLE_MIN_ROW, Math.min(paysW < 340 ? 22 : 26, (playH0 - TEXT - HOLD - FAIR - 190) / rows)) : 16;
  const playH = wide ? playH0 : playH0 - paysRow * paysRows - GAP - 2;
  const room = playH - TEXT - HOLD - FAIR - GAP * 2 - 12;
  const byWidth = (playW - GAP * 4) / 5;
  const share = single ? 1 : n >= 25 ? 0.36 : n >= 10 ? 0.4 : 0.44;
  const cardW = Math.floor(Math.max(short && n >= 50 ? 30 : 38, Math.min(byWidth, (single ? 150 : 104) * big, (room * share) / CARD_RATIO)));
  const miniH = room - cardW * CARD_RATIO - GAP;
  const reelW = reelCard(playW, room);

  const holdRow = short ? null : (
    <View style={[styles.cards, { gap: reel ? 6 : GAP }]}>
      {FIVE.map((i) => (
        <CabinetButton key={i} label={holds[i] ? "Held" : "Hold"} onPress={() => p.toggleHold(i)} tone="yellow" active={inHand && holds[i]!} disabled={phase !== "dealt"} height={28} fontSize={reel && reelW < 48 ? 9 : 10} haptic={false} style={{ width: reel ? reelW : cardW }} testID={`hold-${i}`} accessibilityLabel={`${holds[i] ? "Release" : "Hold"} card ${i + 1}`} />
      ))}
    </View>
  );

  const fairBadge = <FairnessBadge state={p.fairState} onPress={p.fair && p.done ? () => setFairOpen(true) : undefined} />;

  const paysGrid = (
    <PaytableGrid game={game} table={table} coins={bet.coins} coinValue={bet.coinValue} full={(single || wide) && mode.extra === 0 && paysW >= 340} columns={columns} hits={hits} blink={!reduceMotion && p.done} onPress={() => setPays(true)} rowHeight={paysRow} width={paysW} />
  );

  const mainCards = (
    <View style={[styles.cards, { gap: GAP }]}>
      {(carry && mainTimes > 1) ? (
        <View style={[styles.mainBadge, mainNext && styles.mainBadgeNext]} testID="main-times"><AppText style={styles.mainBadgeText}>{mainNext ? `Next ${mainTimes}×` : `${mainTimes}×`}</AppText></View>
      ) : null}
      {short && inHand ? holds.map((h, i) => (h ? <View key={`h${i}`} pointerEvents="none" style={[styles.heldTag, { left: "50%", marginLeft: (i - 2.5) * (cardW + GAP) + GAP / 2, width: cardW }]}><AppText style={styles.heldTagText}>HELD</AppText></View> : null)) : null}
      {mainFaces.map((face, i) => {
        const drawnBefore = holds.slice(0, i).filter((h) => !h).length;
        const lit = !!result && revealedMain && result.lines[0]!.win > 0 && winningCards(game, result.lines[0]!.cards).includes(i);
        return (
          <PlayingCard
            key={`${p.round}-${i}`}
            testID={`card-${i}`}
            cardIndex={face}
            faceDown={face === null}
            held={inHand && holds[i]!}
            highlighted={lit}
            dimmed={!!result && revealedMain && result.lines[0]!.win > 0 && !lit}
            showHeldTab={false}
            width={cardW}
            flipDelay={reduceMotion ? 0 : result ? drawnBefore * cabTiming.drawStep : i * cabTiming.dealStep}
            onPress={() => p.toggleHold(i)}
            disabled={phase !== "dealt"}
            accessibilityLabel={face === null ? `Card ${i + 1}, face down` : `${spokenCard(face)}${holds[i] && inHand ? ", held" : ""}`}
          />
        );
      })}
    </View>
  );

  const title = view === "menu" ? "Video Poker" : game.name;
  const subtitle = view === "menu"
    ? "Choose how to play, then a game"
    : `${bet.mode === "hands" ? "" : `${mode.name} · `}${n} ${reel ? "lines" : n === 1 ? "hand" : "hands"} · ${tableName(table.id)} · ${percent(returnOf(game.id, table.id, bet))}`;

  return (
    <View style={styles.root} testID="video-poker">
      <View style={styles.behind} pointerEvents="none">
        <Picture id={winW > winH ? "bg_poker_wide" : "bg_poker_tall"} width={winW} height={winH} cover />
      </View>
      <SafeAreaView style={styles.flex} edges={["top", "bottom", "left", "right"]}>
        <View style={styles.topBar}>
          <Pressable onPress={back} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={view === "play" && !locked ? "All video poker games" : "Back to lobby"} hitSlop={8} testID="game-back">
            <Ionicons name={view === "play" && !locked ? "grid-outline" : "chevron-back"} size={20} color={cab.white} />
          </Pressable>
          <View style={styles.flex}>
            <AppText style={styles.title} numberOfLines={1}>{title}</AppText>
            <AppText style={styles.subtitle} numberOfLines={1} testID="poker-subtitle">{subtitle}</AppText>
          </View>
          {short && view === "play" && phase !== "idle" ? fairBadge : null}
          {p.isAuthenticated ? (
            <Pressable onPress={() => { haptic("light"); openBuy(); }} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel="Add coins" hitSlop={8} testID="add-coins">
              <Ionicons name="add" size={22} color={cab.yellow} />
            </Pressable>
          ) : null}
          {view === "play" ? (
            <Pressable onPress={() => { haptic("light"); setPays(true); }} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel="Rules and payouts" hitSlop={8} testID="game-info">
              <Ionicons name="information-circle-outline" size={22} color={cab.yellow} />
            </Pressable>
          ) : null}
        </View>

        {view === "menu" ? (
          <>
            {p.notice}
            <PokerMenu bet={chosen} tables={tables ?? {}} onBet={setPoker} onPlay={(id) => { p.reset(); setPoker({ game: id }); setView("play"); }} />
          </>
        ) : !p.isAuthenticated ? (
          <View style={styles.locked}>
            <EmptyState icon="wallet-outline" title="Sign in to start playing" body="Your credits and every hand are tied to your wallet. You can look at the pays first." cta={{ label: "Connect wallet", onPress: openConnect, testID: "connect-wallet" }} testID="video-poker-locked" />
            <Button label="See pays" variant="ghost" icon="grid-outline" onPress={() => setPays(true)} testID="paytable-button" />
          </View>
        ) : (
          <View style={styles.flex} onLayout={(e) => setBody({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            <View style={[styles.body, { width: width + SIDE * 2 }]}>
              <Toast message={p.toast?.message ?? null} tone={p.toast?.tone ?? "danger"} onHide={p.hideToast} />
              {p.notice}
              <View style={[styles.flex, wide ? styles.side : styles.stack]}>
                <View style={{ width: paysW, justifyContent: "center" }}>{paysGrid}</View>
                <View style={[styles.play, { width: playW }]}>
                  {reel ? (
                    <ReelWindow window={cells} held={holds} spin={result && !reduceMotion ? p.round : null} card={reelW} lines={n} wins={lineWins} onToggle={p.toggleHold} disabled={phase !== "dealt"} />
                  ) : n > 1 ? (
                    <MiniHands hands={minis} width={playW} height={miniH} badge={carry} />
                  ) : null}
                  <View style={[styles.banner, { height: TEXT }]} accessibilityLiveRegion="polite" testID="cabinet-banner">
                    <AppText numberOfLines={1} style={[styles.bannerMain, white && styles.white, boost > 1 && styles.boost]} testID="banner-main">{main}</AppText>
                    <AppText numberOfLines={1} style={[styles.bannerSub, white && styles.white]} testID="banner-sub">{sub}</AppText>
                  </View>
                  {reel ? null : mainCards}
                  {holdRow}
                  {short ? null : (
                    <View style={styles.fair}>
                      {phase === "idle" ? null : fairBadge}
                    </View>
                  )}
                </View>
              </View>
              <MeterBar win={p.win} bet={stake} credit={p.credit} showUsd={showUsd} onToggleUnits={() => { haptic("select"); setShowUsd((u) => !u); }} />
              <ControlDeck
                coins={bet.coins} coinValue={bet.coinValue} stake={stake} lines={n} lineWord={reel ? "Lines" : "Hands"}
                mode={inHand ? "draw" : "deal"} busy={p.busy || p.cooling} locked={locked || (phase === "drawn" && !p.done)} fixedCoins={mode.extra > 0} heldCount={holds.filter(Boolean).length}
                onLines={() => change({ lines: next(mode.lines, chosen.lines) })}
                onCoinValue={() => change({ coinValue: next(coinValuesFor(chosen), chosen.coinValue) })}
                onBetOne={betOne} onBetMax={betMax} onPrimary={primary}
              />
            </View>
          </View>
        )}
      </SafeAreaView>

      <PaysSheet visible={pays} onClose={() => setPays(false)} bet={bet} />
      <FairRoundSheet
        visible={fairOpen} onClose={() => setFairOpen(false)} fair={p.fair} nextHash={null} testID="fairness-sheet"
        outcome={result ? `the five cards dealt and ${n === 1 ? "the cards drawn" : reel ? `the ${n} lines` : `all ${n} hands`}${carry ? ", with the multipliers shown at the deal" : ""}` : ""}
        formula={`Pack: keccak256 shuffle of serverSeed:clientSeed:0. Every other choice: keccak256(serverSeed:clientSeed:0:label).${carry ? " Carry X multipliers come from your hand before this one. This check uses them as they were shown and does not look back at that hand." : ""}`}
      />
      <WinOverlay visible={!!p.overlay} tier={p.overlay?.tier ?? "big"} title={p.overlay?.title ?? ""} amount={p.overlay?.amount ?? 0} onDismiss={p.dismissOverlay} silent />
    </View>
  );
}

const styles = StyleSheet.create({
  behind: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
  root: { flex: 1, backgroundColor: cab.screenBottom },
  flex: { flex: 1 },
  topBar: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: SIDE, paddingVertical: spacing.xs },
  iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.35)", alignItems: "center", justifyContent: "center" },
  title: { ...cabText.banner, fontSize: 16, lineHeight: 20, letterSpacing: 1 },
  subtitle: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, color: cab.dimWhite },
  locked: { flex: 1, justifyContent: "center", gap: spacing.sm, paddingHorizontal: spacing.md },
  body: { flex: 1, alignSelf: "center", paddingHorizontal: SIDE, paddingBottom: spacing.sm, gap: GAP },
  side: { flexDirection: "row", gap: SIDE },
  stack: { gap: GAP },
  play: { flex: 1, justifyContent: "center", gap: GAP, minHeight: 0 },
  banner: { alignItems: "center", justifyContent: "center" },
  bannerMain: { ...cabText.banner, fontSize: 20, lineHeight: 24, textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 5 },
  bannerSub: { fontFamily: fonts.heavy, fontSize: 12, lineHeight: 16, color: cab.yellow, letterSpacing: 0.8, textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 4 },
  white: { color: cab.white },
  boost: { color: "#FF9BF3" },
  cards: { flexDirection: "row", justifyContent: "center" },
  mainBadge: { position: "absolute", zIndex: 6, top: -32, left: 0, backgroundColor: cab.yellow, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  mainBadgeNext: { backgroundColor: "#7A2BD6" },
  mainBadgeText: { fontFamily: fonts.heavy, fontSize: 14, lineHeight: 18, color: cab.white, textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 2 },
  heldTag: { position: "absolute", zIndex: 6, bottom: 4, alignItems: "center" },
  heldTagText: { fontFamily: fonts.heavy, fontSize: 10, lineHeight: 15, letterSpacing: 1, paddingHorizontal: 7, borderRadius: 7, overflow: "hidden", backgroundColor: cab.yellow, color: cab.yellowInk },
  fair: { alignItems: "center", justifyContent: "center", height: 28 },
});
