import React, { memo, useEffect, useMemo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { fonts, palette } from "@/theme";
import { Picture } from "@/components/art/Picture";
import type { PictureId } from "@/components/art/pictures";
import { AppText } from "@/components/ui";
import { BOARD_COLS, BOARD_ROWS, CARD_STYLES, cellA11yLabel, type KenoMode } from "./kenoModel";
import { CardGlyph } from "./CardGlyph";

export const DIVIDER_H = 4;
export const BOARD_PAD = 3;
const HAIRLINE = "rgba(233,196,106,0.16)";
const HIT_INK = palette.ink;
/** Ball for a hit on card A, B, C or D; gold when several cards share it. */
const BALLS: readonly PictureId[] = ["ball_blue", "ball_amber", "ball_teal", "ball_orchid"];
const PIP = 12; // corner card glyph, inset inside the cell (clear of the grid lines)
const PIP_INSET = 4;

interface CellProps {
  n: number;
  w: number;
  h: number;
  mode: KenoMode;
  markMask: number; // bit i = marked on card i
  activeCard: number;
  drawn: boolean;
  disabled: boolean;
  reduceMotion: boolean;
  onToggle: (n: number) => void;
}

const maskToCards = (mask: number): number[] => [0, 1, 2, 3].filter((i) => mask & (1 << i));

const Cell = memo(function Cell({ n, w, h, mode, markMask, activeCard, drawn, disabled, reduceMotion, onToggle }: CellProps) {
  const markedBy = useMemo(() => maskToCards(markMask), [markMask]);
  const marked = markedBy.length > 0;
  const hit = drawn && marked;
  const activeMarked = mode === "single" ? marked : (markMask & (1 << activeCard)) !== 0;
  const single = mode === "single";
  const activeColor = CARD_STYLES[single ? 0 : activeCard]!.color;
  const ball = Math.min(w, h) - 3;

  const scale = useSharedValue(1);
  useEffect(() => {
    if (hit && !reduceMotion) scale.value = withSequence(withTiming(1.15, { duration: 90 }), withTiming(1, { duration: 90 }));
  }, [hit, reduceMotion, scale]);
  const pulse = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Pressable
      onPress={() => onToggle(n)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={cellA11yLabel(n, markedBy, drawn, mode)}
      accessibilityState={{ selected: activeMarked, disabled }}
      testID={`keno-cell-${n}`}
      style={({ pressed }) => [
        styles.cell,
        { width: w, height: h },
        n % BOARD_COLS === 0 && styles.lastCol,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <Animated.View style={[styles.center, pulse]}>
        {drawn ? (
          <View style={[styles.ball, hit ? null : styles.missed]}>
            <Picture id={hit ? (markedBy.length === 1 ? BALLS[markedBy[0]!]! : "ball_gold") : "ball_ivory"} width={ball} height={ball} />
          </View>
        ) : activeMarked ? (
          <View
            style={[
              styles.markFill,
              { width: w - 6, height: h - 6, borderColor: activeColor, backgroundColor: `${activeColor}40` },
            ]}
          />
        ) : null}
        <AppText style={[styles.num, drawn && [styles.numDrawn, { fontSize: Math.min(16, ball * 0.36) }]]} allowFontScaling={false}>
          {n}
        </AppText>
      </Animated.View>
      {single && hit ? (
        <View style={[styles.pip, styles.tl]} pointerEvents="none">
          <CardGlyph glyph={CARD_STYLES[0]!.glyph} color={CARD_STYLES[0]!.color} size={PIP} outline={HIT_INK} />
        </View>
      ) : null}
      {!single
        ? markedBy.map((i) => {
            const cs = CARD_STYLES[i]!;
            return (
              <View key={i} style={[styles.pip, styles[cs.corner]]} pointerEvents="none">
                <CardGlyph glyph={cs.glyph} color={cs.color} size={PIP} outline={hit ? HIT_INK : undefined} />
              </View>
            );
          })
        : null}
    </Pressable>
  );
});

export const BALL_PICTURES: readonly PictureId[] = [...BALLS, "ball_gold", "ball_ivory"];

interface KenoBoardProps {
  mode: KenoMode;
  cards: readonly (readonly number[])[];
  activeCard: number;
  drawn: readonly number[];
  cellW: number;
  cellH: number;
  disabled: boolean;
  drawing: boolean;
  reduceMotion: boolean;
  onToggle: (n: number) => void;
  onSkip: () => void;
}

export function KenoBoard({ mode, cards, activeCard, drawn, cellW, cellH, disabled, drawing, reduceMotion, onToggle, onSkip }: KenoBoardProps) {
  const masks = useMemo(() => {
    const m = new Array<number>(81).fill(0);
    cards.forEach((spots, i) => spots.forEach((s) => (m[s] = m[s]! | (1 << i))));
    return m;
  }, [cards]);
  const drawnSet = useMemo(() => new Set(drawn), [drawn]);

  const rows = Array.from({ length: BOARD_ROWS }, (_, r) => r);
  return (
    <View style={styles.bezel} testID="keno-board">
      <View style={styles.frame}>
        {rows.map((r) => (
          <React.Fragment key={r}>
            {r === BOARD_ROWS / 2 ? (
              <LinearGradient
                colors={[palette.goldDeep, palette.goldLight, palette.goldDeep]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={styles.divider}
              />
            ) : null}
            <View style={styles.row}>
              {Array.from({ length: BOARD_COLS }, (_, c) => {
                const n = r * BOARD_COLS + c + 1;
                return (
                  <Cell
                    key={n}
                    n={n}
                    w={cellW}
                    h={cellH}
                    mode={mode}
                    markMask={masks[n]!}
                    activeCard={activeCard}
                    drawn={drawnSet.has(n)}
                    disabled={disabled}
                    reduceMotion={reduceMotion}
                    onToggle={onToggle}
                  />
                );
              })}
            </View>
          </React.Fragment>
        ))}
      </View>
      {drawing ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onSkip}
          accessibilityRole="button"
          accessibilityLabel="Skip to result"
          testID="keno-skip"
        />
      ) : null}
    </View>
  );
}

/** Total board height for a given cell height (for fitting the screen). */
export const boardHeight = (cellH: number): number => cellH * BOARD_ROWS + DIVIDER_H + BOARD_PAD * 2 + 4;

const styles = StyleSheet.create({
  bezel: {
    alignSelf: "center",
    padding: BOARD_PAD,
    borderRadius: 10,
    backgroundColor: "rgba(2,4,20,0.6)",
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.45)",
  },
  frame: { backgroundColor: "rgba(9,13,30,0.8)", borderRadius: 6, overflow: "hidden", borderWidth: 1, borderColor: HAIRLINE },
  row: { flexDirection: "row" },
  divider: { height: DIVIDER_H },
  cell: {
    alignItems: "center",
    justifyContent: "center",
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: HAIRLINE,
  },
  lastCol: { borderRightWidth: 0 },
  pressed: { backgroundColor: palette.surfaceHi },
  center: { alignItems: "center", justifyContent: "center", width: "100%", height: "100%" },
  ball: { position: "absolute" },
  missed: { opacity: 0.82, transform: [{ scale: 0.86 }] },
  markFill: { position: "absolute", borderWidth: 2, borderRadius: 6 },
  num: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 19, color: palette.ivory, fontVariant: ["tabular-nums"] },
  numDrawn: { color: HIT_INK, fontFamily: fonts.heavy },
  pip: { position: "absolute" },
  tl: { top: PIP_INSET, left: PIP_INSET },
  tr: { top: PIP_INSET, right: PIP_INSET },
  bl: { bottom: PIP_INSET, left: PIP_INSET },
  br: { bottom: PIP_INSET, right: PIP_INSET },
});
