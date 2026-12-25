import React, { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { usePictures } from "@/components/art/Picture";
import { AppText, Button, ChipGraphic, ChipRack, EmptyState, FairnessBadge, GameHeader, Screen, SegmentedControl, Sheet, Toast, haptic } from "@/components/ui";
import { Cloth, SILKS, HORSE_PICTURES } from "@/components/derby/Horse";
import { Track } from "@/components/derby/Track";
import { RACE_MS, racePlan } from "@/components/derby/race";
import { useLayout } from "@/components/layout/useLayout";
import { IconAction } from "@/components/table/IconAction";
import { FairRoundSheet, NetLine, PayRow, TitleLine, feltCaption } from "@/components/table/TableParts";
import { useOneShotTable, usePlayWhenReady } from "@/components/table/useOneShotTable";
import { WinOverlay } from "@/components/WinOverlay";
import { formatCoins } from "@/config/brand";
import { derbyApi, type OneShotResult } from "@/services/api";
import {
  DERBY_BET_STEP,
  DERBY_MAX_BETS,
  DERBY_MAX_TOTAL,
  HORSES,
  derbyReturn,
  raceCard,
  returnPer10,
  verifyDerby,
  type DerbyBet,
  type DerbyBetType,
} from "@/services/derbyFair";
import { playSound, playVoice } from "@/services/soundService";
import { useSettingsStore } from "@/stores/settingsStore";
import { useUiStore } from "@/stores/uiStore";
import { fonts, palette, radius, spacing } from "@/theme";

const CHIPS = [10, 50, 100];
const ALL = Array.from({ length: HORSES }, (_, i) => i + 1);
const PAIRS = ALL.flatMap((a) => ALL.filter((b) => b > a).map((b) => [a, b]));
const KINDS: { value: DerbyBetType; label: string; hint: string }[] = [
  { value: "win", label: "Win", hint: "Your horse finishes first" },
  { value: "quinella", label: "Quinella", hint: "Your two horses finish first and second, in either order" },
  { value: "exacta", label: "Exacta", hint: "First and second in exact order: pick the winner's row" },
];
const HISTORY_KEEP = 12;

type Slip = Record<string, DerbyBet>;
const keyOf = (type: DerbyBetType, horses: readonly number[]) => `${type}-${horses.join("-")}`;
const totalOf = (s: Slip) => Object.values(s).reduce((a, b) => a + b.amount, 0);
/** "4.7": what one coin comes back as when the bet wins, stake included. */
const odds = (per10: number) => (per10 >= 1000 ? String(Math.floor(per10 / 10)) : (per10 / 10).toFixed(1));

interface Race {
  slip: Slip;
  weights: number[];
  finish: number[];
  salt: number;
  net: number;
  wagered: number;
  returned: number;
}

export default function DerbyScreen() {
  usePictures(HORSE_PICTURES);
  const cardRef = useRef<number[]>([]); // the race card the player bet on
  const verify = useCallback(
    (r: OneShotResult & { weights: number[]; finish: number[] }, bets: DerbyBet[]) => verifyDerby(r, bets, cardRef.current),
    [],
  );
  const table = useOneShotTable({ api: derbyApi, sounds: "derby", verify });
  const { balance, session, later } = table;
  const { isDesktop } = useLayout();
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);

  const [chip, setChip] = useState(10);
  const [kind, setKind] = useState<DerbyBetType>("win");
  const [slip, setSlip] = useState<Slip>({});
  const [undo, setUndo] = useState<Slip[]>([]);
  const [last, setLast] = useState<Slip>({});
  const [race, setRace] = useState<Race | null>(null);
  // betting: the next card is open. off: bets are in. racing: horses are running. result: the finished race is up.
  const [phase, setPhase] = useState<"betting" | "off" | "racing" | "result">("betting");
  const [history, setHistory] = useState<number[][]>([]);
  const [sheet, setSheet] = useState<"fair" | "rules" | null>(null);
  const [width, setWidth] = useState(0);

  // Worked out here from the seed fingerprint, not taken from the server.
  const nextCard = useMemo(() => (session ? raceCard(session.serverSeedHash, session.clientSeed, session.nonce) : null), [session]);
  const showing = phase === "result" || phase === "racing" ? race : null;
  const weights = showing?.weights ?? (phase === "off" ? cardRef.current : nextCard);
  const total = totalOf(slip);
  const lastTotal = totalOf(last);
  const canBet = phase === "betting" && nextCard !== null;
  const settled = phase === "result" ? race : null;

  const place = useCallback(
    (next: Slip) => {
      const t = totalOf(next);
      const problem =
        t > balance ? "Not enough coins for that bet."
        : t > DERBY_MAX_TOTAL ? "The limit is 1,000 coins a race."
        : Object.keys(next).length > DERBY_MAX_BETS ? `Up to ${DERBY_MAX_BETS} different bets a race.`
        : null;
      if (problem) {
        haptic("warning");
        return table.warn(problem);
      }
      setUndo((u) => [...u.slice(-49), slip]);
      setSlip(next);
      haptic("light");
      void playSound("chip_place");
    },
    [balance, slip, table],
  );

  const onSpot = useCallback(
    (type: DerbyBetType, horses: number[]) => {
      const k = keyOf(type, horses);
      place({ ...slip, [k]: { type, horses, amount: (slip[k]?.amount ?? 0) + chip } });
    },
    [slip, chip, place],
  );

  const nextRace = useCallback(() => {
    setPhase("betting");
    setRace(null);
    void playVoice("vo_place_bets");
  }, []);

  const starting = useRef<() => unknown>(() => {});
  const playWhenReady = usePlayWhenReady(table.sessionState, !!session && !!nextCard, () => starting.current());
  const start = useCallback(async () => {
    if (phase !== "betting" || !total) return;
    if (!session || !nextCard) { playWhenReady(); return void table.startSession(); }
    const startedAt = Date.now();
    const bets = Object.values(slip);
    cardRef.current = nextCard;
    setPhase("off");
    haptic("medium");
    void playVoice("vo_no_more_bets");
    const r = await table.play(bets, total);
    if (!r) {
      // The odds belong to the old card, so the slip cannot carry over.
      setLast(slip);
      setSlip({});
      setUndo([]);
      return setPhase("betting");
    }
    const salt = parseInt(r.serverSeedHash.slice(2, 8), 16);
    const show = () => {
      setRace({ slip, weights: r.weights, finish: r.finish, salt, net: r.netProfit, wagered: r.totalWagered, returned: r.totalReturn });
      setLast(slip);
      setSlip({});
      setUndo([]);
    };
    const finish = () => {
      setPhase("result");
      setHistory((h) => [r.finish, ...h].slice(0, HISTORY_KEEP));
      table.reveal(r, bets, `${SILKS[r.finish[0]! - 1]!.name} wins`);
    };
    if (reduceMotion) {
      later(table.holdFor(startedAt, 400), () => {
        show();
        finish();
      });
      return;
    }
    const lead = Math.max(0, startedAt + 900 - Date.now());
    later(lead, () => {
      show();
      setPhase("racing");
      void playSound("derby_bell");
      for (let ms = 350; ms < RACE_MS * 0.95; ms += 1000) later(ms, () => void playSound("derby_gallop"));
    });
    // The board lights up once the third horse is home.
    later(lead + RACE_MS * racePlan(r.finish, salt)[r.finish[2]! - 1]!.home, () => haptic("medium"));
    later(lead + RACE_MS, finish);
  }, [phase, total, session, nextCard, slip, table, reduceMotion, later, playWhenReady]);
  starting.current = start;

  if (!table.isAuthenticated) {
    return (
      <Screen variant="felt" edges={["top", "bottom"]} header={<GameHeader title="Golden Mile Derby" balance={0} />}>
        <View style={styles.center}>
          <EmptyState
            icon="wallet-outline"
            title="Sign in to play"
            body="Connect a wallet to bet on the races."
            cta={{ label: "Connect wallet", onPress: openConnect, testID: "derby-connect" }}
          />
        </View>
      </Screen>
    );
  }

  const trackW = Math.min(isDesktop ? width * 0.56 : width, 720);
  const boardSlip = showing ? showing.slip : slip;
  const spot = (type: DerbyBetType, horses: number[]) => {
    const bet = boardSlip[keyOf(type, horses)];
    return {
      per10: weights ? returnPer10(type, horses, weights) : null,
      amount: bet?.amount ?? 0,
      hit: settled ? derbyReturn({ type, horses, amount: DERBY_BET_STEP }, settled.weights, settled.finish) > 0 : false,
      over: settled !== null,
      disabled: !canBet,
      onPress: () => onSpot(type, horses),
      testID: `derby-bet-${keyOf(type, horses)}`,
    };
  };

  return (
    <Screen
      variant="felt"
      maxWidth={1240}
      edges={["top", "bottom"]}
      contentStyle={styles.content}
      header={<GameHeader title="Golden Mile Derby" subtitle="6 horses · pays back up to 96%" balance={table.shownBalance} onAddCoins={openBuy} onInfo={() => setSheet("rules")} />}
    >
      <View style={styles.flex} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="derby-root">
        <ScrollView style={styles.flex} contentContainerStyle={[styles.scroll, isDesktop && styles.scrollWide]} showsVerticalScrollIndicator={false}>
          <View style={styles.stage}>
            {width > 0 ? (
              <Track width={trackW} finish={showing?.finish ?? null} salt={showing?.salt ?? 0} running={phase === "racing"}>
                <Tote phase={phase} finish={settled?.finish ?? null} />
              </Track>
            ) : null}
            <View style={styles.result} accessibilityLiveRegion="polite">
              {settled ? (
                <NetLine net={settled.net} wagered={settled.wagered} returned={settled.returned} testID="derby-net" />
              ) : phase === "racing" ? (
                <TitleLine title="And they're off" sub={`${formatCoins(showing?.wagered ?? 0)} coins riding on this race`} />
              ) : phase === "off" ? (
                <TitleLine title="No more bets" sub="Horses to the gate" />
              ) : (
                <TitleLine title="Place your bets" sub="Odds show what each coin returns, stake included" />
              )}
            </View>
            {isDesktop ? <History races={history} /> : null}
          </View>

          <View style={styles.board}>
            <SegmentedControl options={KINDS} value={kind} onChange={setKind} testIDPrefix="derby-kind" />
            <AppText variant="caption" align="center" style={feltCaption}>
              {KINDS.find((k) => k.value === kind)!.hint}
            </AppText>
            {kind === "win" ? (
              <View style={styles.winGrid}>
                {ALL.map((n) => (
                  <WinSpot key={n} n={n} {...spot("win", [n])} />
                ))}
              </View>
            ) : kind === "quinella" ? (
              <View style={styles.pairGrid}>
                {PAIRS.map((p) => (
                  <View key={p.join()} style={styles.pairCell}>
                    <Cell label={`Quinella ${p.join(" and ")}`} head={p} {...spot("quinella", p)} />
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.matrix}>
                <View style={styles.matrixRow}>
                  <View style={styles.matrixHead}>
                    <AppText style={styles.corner}>1st ↓ 2nd →</AppText>
                  </View>
                  {ALL.map((b) => (
                    <View key={b} style={styles.matrixTop}>
                      <Cloth n={b} size={20} />
                    </View>
                  ))}
                </View>
                {ALL.map((a) => (
                  <View key={a} style={styles.matrixRow}>
                    <View style={styles.matrixHead}>
                      <Cloth n={a} size={24} />
                    </View>
                    {ALL.map((b) => (
                      <View key={b} style={styles.flex}>
                        {a === b ? <View style={styles.blank} /> : <Cell label={`Exacta ${a} then ${b}`} {...spot("exacta", [a, b])} />}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            )}
            <View style={styles.foot}>
              <FairnessBadge state={table.fairState} onPress={() => setSheet("fair")} testID="derby-fairness" />
              <AppText variant="caption" style={feltCaption} testID="derby-bet-count">
                {Object.keys(boardSlip).length}/{DERBY_MAX_BETS} bets
              </AppText>
            </View>
            {isDesktop ? null : <History races={history} />}
          </View>
        </ScrollView>

        <View style={styles.rack}>
          <ChipRack values={CHIPS} value={chip} onChange={setChip} disabled={!canBet} maxAffordable={balance} />
        </View>
        <View style={styles.actions}>
          <IconAction
            icon="arrow-undo"
            label="Undo"
            sound={false}
            disabled={!canBet || undo.length === 0}
            testID="derby-undo"
            onPress={() => {
              setSlip(undo[undo.length - 1]!);
              setUndo((u) => u.slice(0, -1));
              void playSound("chip_collect");
            }}
          />
          <IconAction
            icon="trash-outline"
            label="Clear"
            sound={false}
            disabled={!canBet || total === 0}
            testID="derby-clear"
            onPress={() => {
              setUndo((u) => [...u, slip]);
              setSlip({});
              void playSound("chip_collect");
            }}
          />
          <IconAction icon="repeat" label="Rebet" sound={false} disabled={!canBet || lastTotal === 0} testID="derby-rebet" onPress={() => place(last)} />
          <IconAction
            text="2×"
            label="Double"
            sound={false}
            disabled={!canBet || total === 0}
            testID="derby-double"
            onPress={() => place(Object.fromEntries(Object.entries(slip).map(([k, b]) => [k, { ...b, amount: b.amount * 2 }])))}
          />
          {phase === "result" ? (
            <Button testID="derby-next" label="Next race" size="lg" onPress={nextRace} style={styles.flex} />
          ) : (
            <Button
              testID="derby-start"
              label={phase === "betting" ? (total ? `Start · ${formatCoins(total)}` : "Start race") : "Racing"}
              size="lg"
              haptic={false}
              sound={false}
              onPress={() => void start()}
              loading={phase === "betting" && table.sessionState === "loading"}
              disabled={phase !== "betting" || total === 0}
              style={styles.flex}
              accessibilityLabel={total ? `Start the race, total bet ${total} coins` : "Start the race, place a bet first"}
            />
          )}
        </View>
        <Toast message={table.toast?.message ?? null} tone={table.toast?.tone} onHide={table.hideToast} />
        {table.rgNotice}
      </View>

      {table.overlay ? <WinOverlay visible {...table.overlay} onDismiss={table.dismissOverlay} /> : null}
      <FairRoundSheet
        visible={sheet === "fair"}
        onClose={() => setSheet(null)}
        fair={table.fair}
        nextHash={session?.serverSeedHash ?? null}
        outcome={history[0] ? `the horses came home ${history[0].join(", ")}` : ""}
        formula={'Race card = HMAC-SHA256(seed hash, "clientSeed:nonce:derby-card:i"), so the odds are fixed before you bet. Finish = HMAC-SHA256(serverSeed, "clientSeed:nonce:derby-finish:place"), weighted by each horse\'s chance.'}
        testID="derby-fair-sheet"
      />
      <RulesSheet visible={sheet === "rules"} onClose={() => setSheet(null)} />
    </Screen>
  );
}

/** The board in the infield. */
function Tote({ phase, finish }: { phase: string; finish: number[] | null }) {
  if (finish) {
    return (
      <View style={styles.tote} testID="derby-result" accessibilityLabel={`Result: ${finish.slice(0, 3).join(", ")}`}>
        {finish.slice(0, 3).map((n, i) => (
          <View key={n} style={styles.totePlace}>
            <AppText style={styles.toteText}>{["1st", "2nd", "3rd"][i]}</AppText>
            <Cloth n={n} size={i === 0 ? 30 : 22} />
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={styles.tote}>
      <AppText style={styles.toteText}>{phase === "betting" ? "Betting open" : phase === "off" ? "Bets closed" : "Racing"}</AppText>
    </View>
  );
}

interface SpotProps {
  per10: number | null;
  amount: number;
  hit: boolean;
  over: boolean;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}
const spotLabel = (name: string, p: SpotProps) =>
  `${name}, returns ${p.per10 === null ? "not posted yet" : `${odds(p.per10)} per coin`}${p.amount ? `, ${p.amount} coins bet` : ""}${p.over && p.amount ? (p.hit ? ", won" : ", lost") : ""}`;

function WinSpot({ n, ...p }: { n: number } & SpotProps) {
  return (
    <Pressable
      onPress={p.onPress}
      disabled={p.disabled}
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={spotLabel(`Horse ${n}, ${SILKS[n - 1]!.name}, to win`, p)}
      style={({ pressed }) => [styles.win, p.hit && styles.hit, pressed && styles.pressed]}
    >
      <Cloth n={n} size={30} />
      <View style={styles.flex}>
        <AppText style={styles.horseName} numberOfLines={1}>
          {SILKS[n - 1]!.name}
        </AppText>
        <AppText style={styles.odds}>{p.per10 === null ? "–" : odds(p.per10)}</AppText>
      </View>
      {p.amount ? (
        <View style={p.over && !p.hit && styles.lost}>
          <ChipGraphic value={p.amount} size={32} />
        </View>
      ) : null}
    </Pressable>
  );
}

function Cell({ label, head, ...p }: { label: string; head?: number[] } & SpotProps) {
  return (
    <Pressable
      onPress={p.onPress}
      disabled={p.disabled}
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={spotLabel(label, p)}
      style={({ pressed }) => [styles.cell, p.hit && styles.hit, pressed && styles.pressed]}
    >
      {head ? (
        <View style={styles.cellHead}>
          {head.map((n) => (
            <Cloth key={n} n={n} size={17} />
          ))}
        </View>
      ) : null}
      <AppText style={styles.cellOdds}>{p.per10 === null ? "–" : odds(p.per10)}</AppText>
      {p.amount ? (
        <View style={[styles.cellChip, p.over && !p.hit && styles.lost]} pointerEvents="none">
          <ChipGraphic value={p.amount} size={24} />
        </View>
      ) : null}
    </Pressable>
  );
}

function History({ races }: { races: number[][] }) {
  if (!races.length) return null;
  return (
    <View style={styles.history} accessible accessibilityLabel={`Earlier winners: ${races.map((r) => r[0]).join(", ")}`} testID="derby-history">
      <AppText variant="caption" style={feltCaption}>Winners</AppText>
      {races.map((r, i) => (
        <Cloth key={races.length - i} n={r[0]!} size={20} />
      ))}
    </View>
  );
}

function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Golden Mile Derby" subtitle="Six mechanical horses, two laps" testID="derby-rules-sheet">
      <PayRow name="Win" how="Your horse finishes first." pays="up to ×40" />
      <PayRow name="Quinella" how="Your two horses finish first and second, in either order." pays="posted" />
      <PayRow name="Exacta" how="Your two horses finish first and second in the order you chose." pays="posted" />
      <AppText variant="bodySmall">
        Every race has a new card. The odds on the board are what each coin returns if the bet wins, stake included: 10 coins at 4.0 returns 40. Shorter odds mean a better chance. The result is drawn the moment you press Start; the race shows it.
      </AppText>
      <AppText variant="bodySmall">
        Pays back 96% on every win bet, and between 94% and 96% on quinellas and exactas, because their odds are rounded down to a tenth. Bets are multiples of 10 coins, up to 1,000 coins a race.
      </AppText>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.s12, paddingBottom: spacing.sm },
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: "center" },
  scroll: { gap: spacing.s12, paddingBottom: spacing.sm },
  scrollWide: { flexDirection: "row", alignItems: "flex-start", gap: spacing.lg },
  stage: { alignItems: "center", gap: spacing.sm },
  result: { alignItems: "center", minHeight: 40, justifyContent: "center" },
  board: { flex: 1, gap: spacing.sm },
  winGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing.sm },
  win: {
    width: "49%",
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: palette.feltLine,
    backgroundColor: "rgba(0,0,0,0.25)",
  },
  hit: { borderColor: palette.gold, backgroundColor: "rgba(233,196,106,0.28)" },
  horseName: { fontFamily: fonts.semibold, fontSize: 12, color: palette.textDim },
  odds: { fontFamily: fonts.heavy, fontSize: 18, color: palette.goldLight, fontVariant: ["tabular-nums"] },
  pairGrid: { flexDirection: "row", flexWrap: "wrap", margin: -3 },
  pairCell: { width: "20%", padding: 3 },
  cell: {
    minHeight: 41,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: palette.feltLine,
    backgroundColor: "rgba(0,0,0,0.25)",
  },
  cellHead: { flexDirection: "row", gap: 3, marginTop: 5 },
  cellOdds: { fontFamily: fonts.heavy, fontSize: 13, color: palette.goldLight, fontVariant: ["tabular-nums"], marginBottom: 2 },
  cellChip: { position: "absolute", right: -5, top: -9 },
  lost: { opacity: 0.35 },
  pressed: { transform: [{ scale: 0.97 }] },
  matrix: { gap: 4 },
  matrixRow: { flexDirection: "row", gap: 4, alignItems: "center" },
  matrixHead: { width: 34, alignItems: "center" },
  matrixTop: { flex: 1, alignItems: "center" },
  corner: { fontFamily: fonts.semibold, fontSize: 9, lineHeight: 11, color: palette.textDim, textAlign: "center" },
  blank: { minHeight: 41, borderRadius: radius.sm, backgroundColor: "rgba(0,0,0,0.12)" },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  history: { flexDirection: "row", alignItems: "center", gap: 5, flexWrap: "wrap" },
  tote: { flexDirection: "row", alignItems: "flex-end", justifyContent: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: "rgba(6,20,14,0.72)" },
  totePlace: { alignItems: "center", gap: 2 },
  toteText: { fontFamily: fonts.bold, fontSize: 12, color: palette.goldLight, letterSpacing: 1 },
  rack: { alignItems: "center", paddingVertical: spacing.xs },
  actions: { flexDirection: "row", alignItems: "center", gap: 6 },
});
