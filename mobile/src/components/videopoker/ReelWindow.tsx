import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Polyline } from "react-native-svg";
import { fonts, palette } from "@/theme";
import { AppText, CARD_RATIO, CardFace } from "@/components/ui";
import { spokenCard } from "@/services/cards";
import { REEL_LINES } from "@/services/videoPoker/engine";
import { cab } from "./cabinet";

// Reel Poker: three rows and five reels of cards. A held card fills its reel; the others spin and stop left to right.

const GAP = 6;
export const REEL_FIRST_MS = 700;
export const REEL_STEP_MS = 220;
const PASSING = 9;

export const reelCard = (width: number, height: number): number =>
  Math.max(34, Math.floor(Math.min((width - GAP * 4 - 8) / 5, (height - GAP * 2 - 8) / 3 / CARD_RATIO, 118)));

export interface LineWin { line: number; lit: readonly number[] }

function Reel({ cards, spin, delayIndex, card }: { cards: readonly (number | null)[]; /** New for every spin; null when the reel stands still. */ spin: number | null; delayIndex: number; card: number }) {
  const step = card * CARD_RATIO + GAP;
  const passing = PASSING + delayIndex * 3;
  const y = useSharedValue(0);
  useEffect(() => {
    if (spin === null) { y.value = 0; return; }
    y.value = -passing * step;
    y.value = withDelay(0, withTiming(0, { duration: REEL_FIRST_MS + delayIndex * REEL_STEP_MS, easing: Easing.bezier(0.2, 0.7, 0.3, 1.02) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spin]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  // Cards rushing past are only blur: a fixed run of the pack, the same whatever was drawn.
  const strip = useMemo(() => (spin === null ? cards : [...cards, ...Array.from({ length: passing }, (_, i) => (i * 17 + delayIndex * 11 + 5) % 52)]), [cards, spin, passing, delayIndex]);
  return (
    <Animated.View style={[styles.strip, style]}>
      {strip.map((c, i) => <CardFace key={i} card={c} width={card} />)}
    </Animated.View>
  );
}

export function ReelWindow({
  window, held, spin, card, lines, wins, onToggle, disabled,
}: {
  /** Three rows, top first. Null cells are face down. */
  window: readonly (readonly (number | null)[])[];
  held: readonly boolean[];
  spin: number | null;
  card: number;
  lines: number;
  /** Winning lines to show in turn; empty while the reels run. */
  wins: readonly LineWin[];
  onToggle: (reel: number) => void;
  disabled: boolean;
}) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    setAt(0);
    if (wins.length < 2) return;
    const id = setInterval(() => setAt((n) => (n + 1) % wins.length), 1100);
    return () => clearInterval(id);
  }, [wins]);
  const shown = wins[at % Math.max(1, wins.length)];
  const step = card * CARD_RATIO + GAP;
  const height = step * 3 - GAP, width = (card + GAP) * 5 - GAP;
  const path = shown ? REEL_LINES[shown.line]! : null;
  const open = held.map((h, i) => (h ? -1 : i)).filter((i) => i >= 0);
  return (
    <View style={[styles.frame, { width: width + 8, height: height + 8 }]} testID="reel-window">
      <View style={[styles.reels, { height }]}>
        {held.map((h, reel) => {
          const middle = window[1]![reel];
          const cards = window.map((r) => r[reel] ?? null);
          return (
            <Pressable
              key={reel}
              testID={`card-${reel}`}
              onPress={() => onToggle(reel)}
              disabled={disabled}
              style={[styles.reel, { width: card, height }, h && !shown && styles.reelHeld]}
              accessibilityRole="button"
              accessibilityState={{ selected: h, disabled }}
              accessibilityLabel={middle === null || middle === undefined ? `Reel ${reel + 1}, face down` : `${spokenCard(middle)}${h ? ", held" : ""}`}
            >
              <Reel cards={cards} spin={h ? null : spin} delayIndex={Math.max(0, open.indexOf(reel))} card={card} />
              {path
                ? [0, 1, 2].map((r) => (path[reel] === r && shown!.lit.includes(reel) ? <View key={r} style={[styles.lit, { top: r * step, width: card, height: step - GAP, borderRadius: card * 0.08 }]} /> : <View key={r} style={[styles.shade, { top: r * step, width: card, height: step - GAP, borderRadius: card * 0.08 }, path[reel] === r && styles.shadeLight]} />))
                : null}
            </Pressable>
          );
        })}
        {path ? (
          <Svg width={width} height={height} style={styles.over} pointerEvents="none">
            {[["rgba(0,0,0,0.55)", 7], [cab.yellow, 3.5]].map(([color, w]) => (
              <Polyline key={String(w)} points={path.map((r, i) => `${i * (card + GAP) + card / 2},${r * step + (step - GAP) / 2}`).join(" ")} fill="none" stroke={String(color)} strokeWidth={Number(w)} strokeLinejoin="round" strokeLinecap="round" />
            ))}
          </Svg>
        ) : null}
      </View>
      <View style={styles.lineTag}>
        <AppText style={styles.lineText}>{shown ? `LINE ${shown.line + 1}` : `${lines} LINES`}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignSelf: "center", padding: 3, borderWidth: 1, borderColor: cab.rule, borderRadius: 8, backgroundColor: cab.bezel },
  reels: { flexDirection: "row", gap: GAP },
  reel: { overflow: "hidden" },
  reelHeld: { borderRadius: 6, shadowColor: palette.gold, shadowOpacity: 0.9, shadowRadius: 8, shadowOffset: { width: 0, height: 0 } },
  strip: { gap: GAP },
  over: { position: "absolute", left: 0, top: 0 },
  lit: { position: "absolute", borderWidth: 3, borderColor: cab.yellow },
  shade: { position: "absolute", backgroundColor: "rgba(4,8,46,0.62)" },
  shadeLight: { backgroundColor: "rgba(4,8,46,0.15)" },
  lineTag: { position: "absolute", top: -9, right: 10, backgroundColor: cab.red, borderRadius: 4, paddingHorizontal: 7, height: 17, justifyContent: "center" },
  lineText: { fontFamily: fonts.heavy, fontSize: 10, lineHeight: 13, color: cab.white, letterSpacing: 0.8 },
});
