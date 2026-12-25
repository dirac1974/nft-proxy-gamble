import React, { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { usePictures } from "@/components/art/Picture";
import { CARD_PICTURES } from "@/components/ui/PlayingCard";
import { AppText, Button, ChipGraphic, ChipRack, EmptyState, FairnessBadge, GameHeader, Screen, Sheet, Toast, haptic } from "@/components/ui";
import { CardFan } from "@/components/blackjack/CardFan";
import { useLayout } from "@/components/layout/useLayout";
import { IconAction } from "@/components/table/IconAction";
import { FairRoundSheet, NetLine, PayRow, TitleLine, feltCaption } from "@/components/table/TableParts";
import { useOneShotTable, usePlayWhenReady } from "@/components/table/useOneShotTable";
import { WinOverlay } from "@/components/WinOverlay";
import { formatCoins } from "@/config/brand";
import { baccaratApi } from "@/services/api";
import {
  BACCARAT_BETS,
  BACCARAT_MAX_TOTAL,
  baccaratReturn,
  handTotal,
  verifyBaccarat,
  type BaccaratBet,
  type BaccaratBetType,
  type BaccaratHand,
  type BaccaratStakes,
  type BaccaratWinner,
} from "@/services/baccaratFair";
import { playSound, playVoice } from "@/services/soundService";
import { useSettingsStore } from "@/stores/settingsStore";
import { useUiStore } from "@/stores/uiStore";
import { fonts, palette, radius, spacing } from "@/theme";

const CHIPS = [1, 5, 25, 100];
const HISTORY_KEEP = 36;
const WINNER = { player: "Player wins", banker: "Banker wins", tie: "Tie" } as const;
const SIDE = { player: "#3D7BD9", banker: palette.ruby, tie: "#12844F" } as const;
const SPOT: Record<BaccaratBetType, { label: string; pays: string; tint: string }> = {
  playerPair: { label: "Player pair", pays: "11:1", tint: SIDE.player },
  tie: { label: "Tie", pays: "8:1", tint: SIDE.tie },
  bankerPair: { label: "Banker pair", pays: "11:1", tint: SIDE.banker },
  player: { label: "Player", pays: "1:1", tint: SIDE.player },
  banker: { label: "Banker", pays: "1:1", tint: SIDE.banker },
};
const ROWS: BaccaratBetType[][] = [["playerPair", "tie", "bankerPair"], ["player", "banker"]];

const toBets = (s: BaccaratStakes): BaccaratBet[] => BACCARAT_BETS.flatMap((type) => (s[type] ? [{ type, amount: s[type] }] : []));
const totalOf = (s: BaccaratStakes) => toBets(s).reduce((a, b) => a + b.amount, 0);
/** Table order: player, banker, player, banker, then any third cards. */
const dealOrder = (h: BaccaratHand): ("player" | "banker")[] => [
  "player", "banker", "player", "banker",
  ...(h.player.length > 2 ? (["player"] as const) : []),
  ...(h.banker.length > 2 ? (["banker"] as const) : []),
];

interface Round {
  id: string;
  hand: BaccaratHand;
  stakes: BaccaratStakes;
  net: number;
  wagered: number;
  returned: number;
}

export default function BaccaratScreen() {
  usePictures(CARD_PICTURES);
  const table = useOneShotTable({ api: baccaratApi, sounds: "baccarat", verify: verifyBaccarat });
  const { balance, session, later } = table;
  const { isDesktop } = useLayout();
  const reduceMotion = useSettingsStore((s) => s.reduceMotion);
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);

  const [chip, setChip] = useState(5);
  const [stakes, setStakes] = useState<BaccaratStakes>({});
  const [undo, setUndo] = useState<BaccaratStakes[]>([]);
  const [last, setLast] = useState<BaccaratStakes>({});
  const [round, setRound] = useState<Round | null>(null);
  const [shown, setShown] = useState(0); // cards on the table
  const [phase, setPhase] = useState<"betting" | "dealing">("betting");
  const [settled, setSettled] = useState(false);
  const [history, setHistory] = useState<BaccaratWinner[]>([]);
  const [sheet, setSheet] = useState<"fair" | "rules" | null>(null);
  const [width, setWidth] = useState(0);

  const total = totalOf(stakes);
  const canBet = phase === "betting";
  const lastTotal = totalOf(last);

  const place = useCallback(
    (next: BaccaratStakes) => {
      const t = totalOf(next);
      if (t > BACCARAT_MAX_TOTAL || t > balance) {
        haptic("warning");
        table.warn(t > balance ? "Not enough coins for that bet." : "The table limit is 1,000 coins a round.");
        return;
      }
      setUndo((u) => [...u.slice(-49), stakes]);
      setStakes(next);
      haptic("light");
      void playSound("chip_place");
    },
    [balance, stakes, table],
  );

  const starting = useRef<() => unknown>(() => {});
  const playWhenReady = usePlayWhenReady(table.sessionState, !!session, () => starting.current());
  const deal = useCallback(async () => {
    if (!canBet || !total) return;
    if (!session) { playWhenReady(); return void table.startSession(); }
    const startedAt = Date.now();
    const bets = toBets(stakes);
    setPhase("dealing");
    setSettled(false);
    setRound(null);
    setShown(0);
    haptic("medium");
    void playVoice("vo_no_more_bets");
    void playSound("shuffle");
    const r = await table.play(bets, total);
    if (!r) return setPhase("betting"); // the bets stay on the table
    const hand: BaccaratHand = { player: r.player, banker: r.banker, playerTotal: r.playerTotal, bankerTotal: r.bankerTotal, winner: r.winner };
    setRound({ id: session.sessionId, hand, stakes, net: r.netProfit, wagered: r.totalWagered, returned: r.totalReturn });

    const step = reduceMotion ? 60 : 520;
    const lead = reduceMotion ? 0 : Math.max(0, startedAt + 700 - Date.now());
    const n = dealOrder(hand).length;
    for (let i = 1; i <= n; i++) {
      // Third cards get a beat of their own.
      later(lead + i * step + Math.max(0, i - 4) * step, () => {
        setShown(i);
        void playSound("card_deal");
      });
    }
    const done = lead + n * step + (n - 4) * step + (reduceMotion ? 100 : 700);
    later(table.holdFor(startedAt, done), () => {
      setPhase("betting");
      setSettled(true);
      setHistory((h) => [...h, hand.winner].slice(-HISTORY_KEEP));
      setLast(stakes);
      setStakes({});
      setUndo([]);
      if (hand.winner === "tie") void playVoice("vo_push");
      table.reveal(r, bets, `${WINNER[hand.winner]} ${Math.max(hand.playerTotal, hand.bankerTotal)}`);
    });
  }, [canBet, total, session, stakes, table, later, reduceMotion, playWhenReady]);
  starting.current = deal;

  if (!table.isAuthenticated) {
    return (
      <Screen variant="teal" edges={["top", "bottom"]} header={<GameHeader title="Baccarat" balance={0} />}>
        <View style={styles.center}>
          <EmptyState
            icon="wallet-outline"
            title="Sign in to play"
            body="Connect a wallet to take a seat at the baccarat table."
            cta={{ label: "Connect wallet", onPress: openConnect, testID: "baccarat-connect" }}
          />
        </View>
      </Screen>
    );
  }

  const order = round ? dealOrder(round.hand).slice(0, shown) : [];
  const visible = (side: "player" | "banker") => (round ? round.hand[side].slice(0, order.filter((s) => s === side).length) : []);
  const showLastBets = settled && total === 0 && round !== null;
  const handW = Math.max(0, (Math.min(width, 760) - spacing.md) / 2);

  return (
    <Screen
      variant="teal"
      maxWidth={1040}
      edges={["top", "bottom"]}
      contentStyle={styles.content}
      header={<GameHeader title="Baccarat" subtitle="8 decks · no commission" balance={table.shownBalance} onAddCoins={openBuy} onInfo={() => setSheet("rules")} />}
    >
      <View style={styles.flex} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} testID="baccarat-root">
        <ScrollView style={styles.flex} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
          <View style={styles.hands}>
            {(["player", "banker"] as const).map((side) => (
              <Hand key={side} side={side} cards={visible(side)} roundId={round?.id ?? ""} width={handW} big={isDesktop} reduceMotion={reduceMotion} winner={settled ? round!.hand.winner : null} />
            ))}
          </View>

          <View style={styles.result} accessibilityLiveRegion="polite">
            {phase === "dealing" ? (
              <TitleLine title={shown === 0 ? "No more bets" : shown > 4 ? "Third card" : "Dealing…"} sub=" " />
            ) : settled && round ? (
              <>
                <AppText style={[styles.winner, { color: palette.goldLight }]} testID="baccarat-winner">
                  {WINNER[round.hand.winner]} · {Math.max(round.hand.playerTotal, round.hand.bankerTotal)} to {Math.min(round.hand.playerTotal, round.hand.bankerTotal)}
                </AppText>
                <NetLine net={round.net} wagered={round.wagered} returned={round.returned} testID="baccarat-net" />
              </>
            ) : (
              <TitleLine title="Place your bets" sub="Closest to 9 wins. Cards are drawn by fixed rules." />
            )}
          </View>

          <View style={styles.board}>
            {ROWS.map((row, i) => (
              <View key={i} style={styles.spotRow}>
                {row.map((type) => (
                  <Spot
                    key={type}
                    type={type}
                    big={i === 1}
                    amount={(showLastBets ? round!.stakes : stakes)[type] ?? 0}
                    returned={showLastBets && round!.stakes[type] ? baccaratReturn({ type, amount: round!.stakes[type]! }, round!.hand) : null}
                    disabled={!canBet}
                    onPress={() => place({ ...stakes, [type]: (stakes[type] ?? 0) + chip })}
                  />
                ))}
              </View>
            ))}
          </View>

          <BeadRoad history={history} />
          <View style={styles.fair}>
            <FairnessBadge state={table.fairState} onPress={() => setSheet("fair")} testID="baccarat-fairness" />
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
            testID="baccarat-undo"
            onPress={() => {
              setStakes(undo[undo.length - 1]!);
              setUndo((u) => u.slice(0, -1));
              void playSound("chip_collect");
            }}
          />
          <IconAction
            icon="trash-outline"
            label="Clear"
            sound={false}
            disabled={!canBet || total === 0}
            testID="baccarat-clear"
            onPress={() => {
              setUndo((u) => [...u, stakes]);
              setStakes({});
              void playSound("chip_collect");
            }}
          />
          <IconAction icon="repeat" label="Rebet" sound={false} disabled={!canBet || lastTotal === 0} testID="baccarat-rebet" onPress={() => place(last)} />
          <IconAction
            text="2×"
            label="Double"
            sound={false}
            disabled={!canBet || (total === 0 && lastTotal === 0)}
            testID="baccarat-double"
            onPress={() => place(Object.fromEntries(toBets(total ? stakes : last).map((b) => [b.type, b.amount * 2])))}
          />
          <Button
            testID="baccarat-deal"
            label={phase === "dealing" ? "Dealing" : total ? `Deal · ${formatCoins(total)}` : "Deal"}
            size="lg"
            haptic={false}
            sound={false}
            onPress={() => void deal()}
            loading={canBet && table.sessionState === "loading" && total > 0}
            disabled={!canBet || total === 0}
            style={styles.flex}
            accessibilityLabel={total ? `Deal, total bet ${total} coins` : "Deal, place a bet first"}
          />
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
        outcome={round ? `Player ${round.hand.playerTotal}, Banker ${round.hand.bankerTotal}` : ""}
        formula={'Card i = HMAC-SHA256(serverSeed, "clientSeed:nonce:baccarat:i") mod cards left, taken from an eight-deck shoe.'}
        testID="baccarat-fair-sheet"
      />
      <RulesSheet visible={sheet === "rules"} onClose={() => setSheet(null)} />
    </Screen>
  );
}

const Hand = React.memo(function Hand({ side, cards, roundId, width, big, reduceMotion, winner }: { side: "player" | "banker"; cards: number[]; roundId: string; width: number; big: boolean; reduceMotion: boolean; winner: BaccaratWinner | null }) {
  const cardW = big ? 92 : Math.min(66, width * 0.4);
  const fan = useMemo(() => cards.map((card, i) => ({ key: `${roundId}-${side}-${i}`, card })), [cards, roundId, side]);
  const won = winner === side;
  return (
    <View
      style={[styles.hand, { width, borderColor: won ? palette.gold : palette.feltLine }]}
      testID={`baccarat-hand-${side}`}
      accessibilityLabel={`${SPOT[side].label}: ${cards.length ? handTotal(cards) : "no cards"}`}
    >
      <View style={styles.handHead}>
        <AppText style={[styles.handName, won && { color: palette.goldLight }]}>{SPOT[side].label}</AppText>
        <View style={[styles.total, { backgroundColor: SIDE[side] }]}>
          <AppText style={styles.totalText} testID={`baccarat-total-${side}`}>
            {cards.length ? handTotal(cards) : "–"}
          </AppText>
        </View>
      </View>
      <View style={{ height: cardW * 1.42, justifyContent: "center" }}>
        <CardFan cards={fan} width={cardW} maxWidth={width - spacing.md} reduceMotion={reduceMotion} dimmed={winner !== null && winner !== "tie" && !won} />
      </View>
    </View>
  );
});

function Spot({ type, big, amount, returned, disabled, onPress }: { type: BaccaratBetType; big: boolean; amount: number; returned: number | null; disabled: boolean; onPress: () => void }) {
  const s = SPOT[type];
  const profit = returned === null ? null : returned - amount;
  const state = profit === null ? "" : profit > 0 ? `, won ${profit}` : profit === 0 ? ", returned" : ", lost";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={`baccarat-bet-${type}`}
      accessibilityRole="button"
      accessibilityLabel={`${s.label}, pays ${s.pays}${amount ? `, ${amount} coins bet${state}` : ""}`}
      style={({ pressed }) => [
        styles.spot,
        { minHeight: big ? 90 : 82, borderColor: profit !== null && profit > 0 ? palette.gold : `${s.tint}AA`, backgroundColor: `${s.tint}${profit !== null && profit > 0 ? "66" : "2E"}` },
        pressed && styles.pressed,
      ]}
    >
      <AppText style={[styles.spotLabel, big && styles.spotBig]}>{s.label}</AppText>
      <AppText variant="caption" style={feltCaption}>pays {s.pays}</AppText>
      {amount > 0 ? (
        <View style={[styles.spotChip, profit !== null && profit < 0 && styles.lost]} pointerEvents="none">
          <ChipGraphic value={amount} size={32} />
          {profit !== null && profit >= 0 ? <AppText style={styles.gain}>{profit > 0 ? `+${formatCoins(profit)}` : "Push"}</AppText> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

/** Results in the order they fell, six to a column, as on a casino display. */
function BeadRoad({ history }: { history: BaccaratWinner[] }) {
  const cols = Array.from({ length: Math.max(6, Math.ceil(history.length / 6)) }, (_, c) => Array.from({ length: 6 }, (_, r) => history[c * 6 + r]));
  const count = (w: BaccaratWinner) => history.filter((x) => x === w).length;
  return (
    <View style={styles.road} accessible accessibilityLabel={`This session: player ${count("player")}, banker ${count("banker")}, tie ${count("tie")}`} testID="baccarat-road">
      <View style={styles.roadGrid}>
        {cols.map((col, c) => (
          <View key={c}>
            {col.map((w, r) => (
              <View key={r} style={styles.bead}>
                {w ? (
                  <View style={[styles.beadDot, { backgroundColor: SIDE[w] }]}>
                    <AppText style={styles.beadText}>{w[0]!.toUpperCase()}</AppText>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ))}
      </View>
      <View style={styles.roadCounts}>
        {(["player", "banker", "tie"] as const).map((w) => (
          <View key={w} style={styles.roadCount}>
            <View style={[styles.beadDot, { backgroundColor: SIDE[w] }]} />
            <AppText variant="caption" style={feltCaption}>{`${w[0]!.toUpperCase()}${w.slice(1)} ${count(w)}`}</AppText>
          </View>
        ))}
        <AppText variant="caption" style={feltCaption}>Past hands never change the next one.</AppText>
      </View>
    </View>
  );
}

function RulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Baccarat" subtitle="Punto banco · 8 decks, fresh shoe every hand" testID="baccarat-rules-sheet">
      <PayRow name="Player" how="Player hand is closer to 9. Tie returns the stake." pays="1:1" />
      <PayRow name="Banker" how="Banker hand is closer to 9. A banker win with three cards totalling 7 returns the stake; so does a tie." pays="1:1" />
      <PayRow name="Tie" how="Both hands finish equal." pays="8:1" />
      <PayRow name="Player pair / Banker pair" how="That hand's first two cards have the same rank." pays="11:1" />
      <AppText variant="bodySmall">
        Aces count 1, tens and pictures 0, and only the last digit of a total counts. A first-two-card total of 8 or 9 ends the hand. Otherwise the player draws on 0 to 5, and the banker follows the standard table. There are no choices to make after betting.
      </AppText>
      <AppText variant="bodySmall">Pays back: banker 98.98%, player 98.76%, pairs 89.64%, tie 85.64%. Limit 1,000 coins a hand.</AppText>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.s12, paddingBottom: spacing.sm },
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: "center" },
  scroll: { gap: spacing.s12, paddingBottom: spacing.sm },
  hands: { flexDirection: "row", justifyContent: "center", gap: spacing.md },
  hand: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.s12, borderWidth: 1.5, borderRadius: radius.lg, backgroundColor: "rgba(0,0,0,0.22)" },
  handHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  handName: { fontFamily: fonts.display, fontSize: 15, color: palette.text, letterSpacing: 1 },
  total: { minWidth: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  totalText: { fontFamily: fonts.heavy, fontSize: 16, color: palette.ivory, fontVariant: ["tabular-nums"] },
  result: { alignItems: "center", minHeight: 58, justifyContent: "center" },
  winner: { fontFamily: fonts.displayBlack, fontSize: 18, letterSpacing: 0.5 },
  board: { gap: spacing.sm, width: "100%", maxWidth: 760, alignSelf: "center" },
  fair: { width: "100%", maxWidth: 760, alignSelf: "center" },
  spotRow: { flexDirection: "row", gap: spacing.sm },
  spot: { flex: 1, borderWidth: 1.5, borderRadius: radius.md, alignItems: "center", justifyContent: "flex-start", paddingTop: 8 },
  spotLabel: { fontFamily: fonts.bold, fontSize: 13, color: palette.text },
  spotBig: { fontFamily: fonts.display, fontSize: 18, letterSpacing: 1 },
  spotChip: { position: "absolute", bottom: 4, flexDirection: "row", alignItems: "center", gap: 6 },
  gain: { fontFamily: fonts.heavy, fontSize: 13, color: palette.goldLight },
  lost: { opacity: 0.35 },
  pressed: { transform: [{ scale: 0.98 }] },
  road: { flexDirection: "row", gap: spacing.md, alignItems: "center", width: "100%", maxWidth: 760, alignSelf: "center" },
  roadGrid: { flexDirection: "row", borderWidth: 1, borderColor: palette.feltLine, borderRadius: radius.sm, backgroundColor: "rgba(0,0,0,0.22)" },
  bead: { width: 19, height: 17, alignItems: "center", justifyContent: "center" },
  beadDot: { width: 15, height: 15, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  beadText: { fontFamily: fonts.heavy, fontSize: 9, lineHeight: 12, color: palette.ivory },
  roadCounts: { flex: 1, gap: 4 },
  roadCount: { flexDirection: "row", alignItems: "center", gap: 6 },
  rack: { alignItems: "center", paddingVertical: spacing.xs },
  actions: { flexDirection: "row", alignItems: "center", gap: 6 },
});
