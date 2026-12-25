import React, { memo } from "react";
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { fonts, palette, radius, spacing } from "@/theme";
import { AppText, CardFace, haptic } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import type { PokerChoice } from "@/services/api";
import { playSound } from "@/services/soundService";
import { canPlay, coinValuesFor, percent, returnOf, stakeOf, swings, tableName } from "@/services/videoPoker/bets";
import { GAMES, type PokerGame } from "@/services/videoPoker/catalogue";
import { MODES, gameOf, modeOf, tableOf } from "@/services/videoPoker/engine";
import type { PokerChosen } from "@/stores/gameStore";
import { cab, cabText } from "./cabinet";

// The front of the machine: how to play, how many hands, what a coin is worth, and which game.

const c = (rank: number, suit: number) => rank + 13 * suit;
const ACE = 12;
/** Three cards that say what the game is about. */
function sign(g: PokerGame): number[] {
  if (g.deck === 54) return [52, 53, c(ACE, 3)];
  if (g.deck === 53 && g.deuces) return [c(0, 1), 52, c(0, 3)];
  if (g.deck === 53) return [c(11, 2), 52, c(ACE, 3)];
  if (g.deuces) return [c(0, 0), c(0, 2), c(0, 3)];
  if (g.id === "aces-and-eights") return [c(6, 1), c(6, 3), c(ACE, 3)];
  if (g.id === "all-american") return [c(5, 2), c(6, 2), c(7, 2)];
  if (g.id === "tens-or-better") return [c(8, 1), c(8, 2), c(8, 3)];
  if (g.id === "jacks-or-better") return [c(9, 0), c(9, 2), c(9, 3)];
  if (g.id === "triple-double-bonus" || g.id === "double-double-bonus") return [c(ACE, 2), c(ACE, 3), c(1, 1)];
  return [c(ACE, 1), c(ACE, 2), c(ACE, 3)];
}

const GROUPS: { title: string; games: PokerGame[] }[] = [
  { title: "Jacks and bonus games", games: GAMES.filter((g) => !g.deuces && g.deck === 52) },
  { title: "Wild card games", games: GAMES.filter((g) => g.deuces || g.deck > 52) },
];

const Fan = memo(function Fan({ game, card }: { game: PokerGame; card: number }) {
  return (
    <View style={styles.fan} pointerEvents="none">
      {sign(game).map((x, i) => (
        <View key={x} style={{ marginLeft: i ? -card * 0.42 : 0, transform: [{ rotate: `${(i - 1) * 9}deg` }, { translateY: i === 1 ? -2 : 2 }] }}><CardFace card={x} width={card} /></View>
      ))}
    </View>
  );
});

export function PokerMenu({ bet, tables, onBet, onPlay }: { bet: PokerChosen; tables: Record<string, PokerChoice>; onBet: (b: Partial<PokerChosen>) => void; onPlay: (game: string) => void }) {
  const width = Math.min(useWindowDimensions().width, 1180) - spacing.s12 * 2;
  const mode = modeOf(bet.mode)!;
  const cols = width >= 1000 ? 4 : width >= 700 ? 3 : 2;
  const tile = (width - spacing.sm * (cols - 1)) / cols;
  const modeCols = width >= 700 ? 4 : 2;
  const modeW = (width - spacing.sm * (modeCols - 1)) / modeCols;
  const pick = (b: Partial<PokerChosen>) => { haptic("select"); void playSound("ui_toggle"); onBet(b); };
  return (
    <ScrollView contentContainerStyle={[styles.content, { width: width + spacing.s12 * 2 }]} showsVerticalScrollIndicator={false} testID="poker-menu">
      <View style={styles.wrap} accessibilityRole="radiogroup">
        {MODES.map((m) => {
          const on = m.id === bet.mode;
          return (
            <Pressable key={m.id} testID={`poker-mode-${m.id}`} onPress={() => pick({ mode: m.id })} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${m.name}. ${m.blurb}`} style={[styles.mode, { width: modeW }, on && styles.modeOn]}>
              <AppText style={[styles.modeName, on && styles.onInk]}>{m.name}</AppText>
              <AppText style={[styles.modeText, on && styles.onInk]}>{m.blurb}</AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.picks}>
        <Chips word={bet.mode === "reel" ? "Lines" : "Hands"} values={mode.lines} value={bet.lines} onPick={(lines) => pick({ lines })} id="poker-lines" />
        <Chips word="Coin value" values={coinValuesFor(bet)} value={bet.coinValue} onPick={(coinValue) => pick({ coinValue })} id="poker-coin" />
        <View style={styles.stake}>
          <AppText variant="caption">Bet a deal</AppText>
          <AppText style={styles.stakeText} testID="poker-stake">{formatCoins(stakeOf(bet))}</AppText>
        </View>
      </View>
      {GROUPS.map((group) => (
        <View key={group.title} style={styles.group}>
          <AppText variant="overline">{group.title}</AppText>
          <View style={styles.wrap}>
            {group.games.filter((g) => canPlay(g, bet.mode)).map((g) => {
              const now = tables[g.id];
              const table = (now && tableOf(gameOf(g.id)!, now.table)) ?? tableOf(g, g.start)!;
              const open = now?.open !== false;
              const card = Math.min(46, tile * 0.19);
              return (
                <Pressable
                  key={g.id}
                  testID={`poker-game-${g.id}`}
                  disabled={!open}
                  onPress={() => { haptic("medium"); void playSound("ui_tap"); onPlay(g.id); }}
                  style={({ pressed }) => [styles.tile, { width: tile }, !open && styles.closed, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !open }}
                  accessibilityLabel={`${g.name}. ${g.blurb} ${open ? `Pay table ${tableName(table.id)}, pays back ${percent(returnOf(g.id, table.id, bet))}.` : "Closed."}`}
                >
                  <Fan game={g} card={card} />
                  <AppText style={styles.name} numberOfLines={2}>{g.name}</AppText>
                  <AppText variant="caption" numberOfLines={2} style={styles.blurb}>{g.blurb}</AppText>
                  {open ? (
                    <View style={styles.facts}>
                      <AppText style={styles.fact} numberOfLines={1}>{percent(returnOf(g.id, table.id, bet))}</AppText>
                      <AppText variant="caption" numberOfLines={1}>{swings(g.id, table.id)} swings</AppText>
                    </View>
                  ) : <AppText style={styles.shut}>Closed</AppText>}
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <AppText variant="caption" style={styles.foot}>The percentage is what the game pays back over a very long time with perfect play, worked out from its pay table.</AppText>
    </ScrollView>
  );
}

function Chips({ word, values, value, onPick, id }: { word: string; values: readonly number[]; value: number; onPick: (n: number) => void; id: string }) {
  return (
    <View style={styles.chipGroup} accessibilityRole="radiogroup" accessibilityLabel={word}>
      <AppText variant="caption">{word}</AppText>
      <View style={styles.chips}>
        {values.map((v) => (
          <Pressable key={v} testID={`${id}-${v}`} onPress={() => onPick(v)} accessibilityRole="radio" accessibilityState={{ checked: v === value }} accessibilityLabel={`${v} ${word.toLowerCase()}`} hitSlop={4} style={[styles.chip, v === value && styles.chipOn]}>
            <AppText style={[styles.chipText, v === value && styles.onInk]}>{v}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { alignSelf: "center", padding: spacing.s12, paddingBottom: spacing.xl, gap: spacing.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  mode: { padding: spacing.s12, borderRadius: radius.md, borderWidth: 1, borderColor: cab.rule, backgroundColor: "rgba(8,20,112,0.86)", gap: 2 },
  modeOn: { backgroundColor: cab.yellow, borderColor: cab.yellow },
  modeName: { ...cabText.banner, fontSize: 15, lineHeight: 20, letterSpacing: 0.6 },
  modeText: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: palette.text },
  onInk: { color: cab.yellowInk },
  picks: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", gap: spacing.md },
  chipGroup: { gap: spacing.xs },
  chips: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  chip: { minWidth: 42, height: 38, paddingHorizontal: spacing.sm, borderRadius: 8, borderWidth: 1, borderColor: cab.rule, backgroundColor: "rgba(4,8,46,0.86)", alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: cab.yellow, borderColor: cab.yellow },
  chipText: { fontFamily: fonts.heavy, fontSize: 15, color: cab.white },
  stake: { gap: spacing.xs },
  stakeText: { ...cabText.led, fontSize: 24, lineHeight: 38 },
  group: { gap: spacing.sm },
  tile: { padding: spacing.s12, borderRadius: radius.md, borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", backgroundColor: "rgba(6,12,60,0.9)", gap: 3 },
  closed: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.98 }] },
  fan: { flexDirection: "row", paddingLeft: 4, paddingVertical: spacing.xs },
  name: { fontFamily: fonts.heavy, fontSize: 15, lineHeight: 19, color: cab.white },
  blurb: { minHeight: 32 },
  facts: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: spacing.xs },
  fact: { fontFamily: fonts.heavy, fontSize: 14, color: cab.yellow, fontVariant: ["tabular-nums"] },
  shut: { fontFamily: fonts.heavy, fontSize: 13, color: palette.warn },
  foot: { textAlign: "center" },
});
