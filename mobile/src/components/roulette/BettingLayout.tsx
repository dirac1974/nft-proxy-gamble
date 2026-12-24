import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  cancelAnimation,
} from "react-native-reanimated";
import { AppText } from "@/components/ui/AppText";
import { fonts, palette } from "@/theme";
import { BetChip, type ChipState } from "./BetChip";
import {
  cellHitSpot,
  colOf,
  coverage,
  EDGE_X,
  EDGE_Y,
  pocketColor,
  rowOf,
  spots,
  zeroHitSpot,
  zoneOf,
  type BetSpot,
  type PlacedBet,
} from "./rouletteModel";

// One European layout, two ways up. Upright (phones): 0 across the top, numbers three across and twelve down, "2 to 1"
// underneath, dozens and even-money bets down the left. Wide (desktop): the same table turned a quarter to the left.
//
// Everything is placed by two distances from the corner where 0 meets the dozens: `across` the three number columns
// (outside bets are below 0) and `along` the twelve rows (0 itself is below 0).

export interface BetOutcome {
  won: boolean;
  profit: number;
}

export interface BoardGeometry {
  wide: boolean;
  width: number;
  height: number;
  /** One number cell, measured across and along. */
  cross: number;
  step: number;
  /** Depth of the zero, the "2 to 1" boxes, and the two strips of outside bets. */
  zero: number;
  colBet: number;
  side: number;
  point: (across: number, along: number) => { x: number; y: number };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PAD = 8;
const RAIL = 12; // room for the street chips on the outer line

/** Board height that does not depend on the size of a row: `perRow` rows' worth comes on top. */
export const BOARD_FRAME = PAD * 2;
export const ROWS_TALL = 12 + 1.2 + 0.95;

/** `rowH`: height of one number cell as seen on the screen. */
export function boardGeometry(width: number, rowH: number, wide = false): BoardGeometry {
  if (wide) {
    const cross = rowH;
    const side = Math.round(rowH * 0.8);
    const step = (width - PAD * 2) / (12 + 1 + 1.05);
    const zero = step;
    const top = PAD + RAIL;
    return {
      wide,
      width,
      height: top + cross * 3 + side * 2 + PAD,
      cross,
      step,
      zero,
      colBet: step * 1.05,
      side,
      point: (across, along) => ({ x: PAD + zero + along, y: top + cross * 3 - across }),
    };
  }
  const side = Math.round(Math.min(46, Math.max(34, width * 0.115)));
  const zero = Math.round(rowH * 1.2);
  const colBet = Math.round(rowH * 0.95);
  const cross = (width - PAD - side * 2 - RAIL) / 3;
  return {
    wide,
    width,
    height: PAD + zero + rowH * 12 + colBet + PAD,
    cross,
    step: rowH,
    zero,
    colBet,
    side,
    point: (across, along) => ({ x: PAD + side * 2 + across, y: PAD + zero + along }),
  };
}

function rectOf(g: BoardGeometry, across: number, along: number, dAcross: number, dAlong: number): Rect {
  const p = g.point(across, along);
  const q = g.point(across + dAcross, along + dAlong);
  return { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(q.x - p.x), h: Math.abs(q.y - p.y) };
}

const EVEN_ORDER = ["low", "even", "red", "black", "odd", "high"] as const;

export function spotAnchor(spot: BetSpot, g: BoardGeometry): { x: number; y: number } {
  switch (spot.type) {
    case "dozen":
      return g.point(-g.side / 2, (spot.value! - 0.5) * 4 * g.step);
    case "column":
      return g.point((spot.value! - 0.5) * g.cross, 12 * g.step + g.colBet / 2);
    case "red":
    case "black":
    case "odd":
    case "even":
    case "low":
    case "high":
      return g.point(-1.5 * g.side, (EVEN_ORDER.indexOf(spot.type) + 0.5) * 2 * g.step);
    default:
      break;
  }
  const nums = spot.numbers ?? [];
  if (nums.length === 1 && nums[0] === 0) return g.point(1.5 * g.cross, -g.zero / 2);
  const others = nums.filter((n) => n !== 0);
  const mean = (f: (n: number) => number) => others.reduce((t, n) => t + f(n), 0) / others.length;
  const across = mean((n) => (colOf(n) - 0.5) * g.cross);
  const along = mean((n) => (rowOf(n) - 0.5) * g.step);
  if (nums.includes(0)) return g.point(spot.type === "corner" ? 3 * g.cross : across, 0);
  return g.point(spot.type === "street" || spot.type === "line" ? 3 * g.cross : across, along);
}

interface BettingLayoutProps {
  width: number;
  rowHeight: number;
  /** The table turned on its side, for wide screens. */
  wide?: boolean;
  bets: readonly PlacedBet[];
  outcomes: Record<string, BetOutcome> | null;
  winningNumber: number | null;
  dollyNumber: number | null;
  disabled: boolean;
  reduceMotion: boolean;
  onPlace: (spot: BetSpot) => void;
}

const CELL_FILL = { red: "#B71F33", black: "#16181E", green: "#0F7A49" } as const;

export const BettingLayout = memo(function BettingLayout({
  width,
  rowHeight,
  wide = false,
  bets,
  outcomes,
  winningNumber,
  dollyNumber,
  disabled,
  reduceMotion,
  onPlace,
}: BettingLayoutProps) {
  const g = useMemo(() => boardGeometry(width, rowHeight, wide), [width, rowHeight, wide]);
  const [preview, setPreview] = useState<ReadonlySet<number>>(EMPTY);

  const showPreview = useCallback((spot: BetSpot | null) => {
    setPreview(spot ? new Set(coverage(spot)) : EMPTY);
  }, []);

  const numberSpot = useCallback(
    (n: number, e?: GestureResponderEvent): BetSpot => {
      const ne = e?.nativeEvent;
      if (!ne || typeof ne.locationX !== "number") return spots.straight(n);
      // Where in the box, measured the table's way: on the wide table "across" runs up the screen.
      const deep = n === 0 ? g.cross * 3 : g.cross;
      const across = g.wide ? deep - ne.locationY : ne.locationX;
      const along = g.wide ? ne.locationX : ne.locationY;
      if (n === 0) return zeroHitSpot(across, along, deep, g.zero);
      return cellHitSpot(n, zoneOf(across, g.cross, EDGE_X), zoneOf(along, g.step, EDGE_Y));
    },
    [g],
  );

  const wonKeys = useMemo(() => {
    const s = new Set<string>();
    if (outcomes) for (const [k, o] of Object.entries(outcomes)) if (o.won) s.add(k);
    return s;
  }, [outcomes]);

  const chipSize = Math.round(Math.max(20, Math.min(36, Math.min(g.step, g.cross) * 0.72)));

  const outsideCell = (
    spot: BetSpot,
    rect: Rect,
    label: React.ReactNode,
    testID: string,
    a11y: string,
  ) => (
    <Pressable
      key={spot.key}
      testID={testID}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${a11y} bet`}
      onPressIn={() => showPreview(spot)}
      onPressOut={() => showPreview(null)}
      onPress={() => onPlace(spot)}
      style={[
        styles.cell,
        { left: rect.x, top: rect.y, width: rect.w, height: rect.h },
        wonKeys.has(spot.key) && styles.cellWon,
      ]}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {label}
      </View>
    </Pressable>
  );

  const printed = (text: string, { w, h }: Rect) => {
    const size = g.wide ? Math.min(20, h * 0.36) : 12;
    const line = (
      <AppText style={[styles.outsideText, { fontSize: size, lineHeight: size * 1.3 }]} numberOfLines={1}>
        {text}
      </AppText>
    );
    if (g.wide) return <View style={[StyleSheet.absoluteFill, styles.center]}>{line}</View>;
    return <View style={[styles.rotWrap, { width: h, height: w, left: (w - h) / 2, top: (h - w) / 2 }]}>{line}</View>;
  };

  // Diamond + word: colour alone must not carry the meaning (colour-blind players).
  const diamond = (fill: string, word: string, w: number, h: number) => {
    const d = g.wide ? h * 0.34 : Math.min(w, h * 0.6) * 0.36;
    const size = g.wide ? Math.min(20, h * 0.36) : Math.min(9, w * 0.23);
    return (
      <View style={[StyleSheet.absoluteFill, styles.center, g.wide ? { flexDirection: "row", gap: d * 1.1 } : [styles.diamondStack, { gap: d * 0.6 }]]}>
        <View style={[styles.diamond, { width: d, height: d, backgroundColor: fill }]} />
        <AppText style={[g.wide ? styles.outsideText : styles.colorWord, { fontSize: size, lineHeight: size * 1.3 }]} numberOfLines={1}>
          {word}
        </AppText>
      </View>
    );
  };

  const evenLabels: Record<(typeof EVEN_ORDER)[number], string> = {
    low: "1–18",
    even: "EVEN",
    red: "RED",
    black: "BLACK",
    odd: "ODD",
    high: "19–36",
  };

  const zeroRect = rectOf(g, 0, -g.zero, 3 * g.cross, g.zero);
  const zeroRound = Math.min(zeroRect.w, zeroRect.h) * 0.62;
  const zeroShape = g.wide ? { borderTopLeftRadius: zeroRound, borderBottomLeftRadius: zeroRound } : { borderTopLeftRadius: zeroRound, borderTopRightRadius: zeroRound };
  const numSize = Math.min(g.wide ? 26 : 18, g.step * (g.wide ? 0.42 : 0.54), g.cross * 0.5);
  const place = (x: Rect) => ({ left: x.x, top: x.y, width: x.w, height: x.h });
  const corner = rectOf(g, -2 * g.side, -g.zero, 2 * g.side, g.zero);

  return (
    <View style={[styles.board, { width: g.width, height: g.height }]} accessibilityLabel="Roulette betting layout" testID="roulette-board">
      <View style={[styles.plaque, place(corner)]} pointerEvents="none">
        <AppText style={[styles.plaqueText, g.wide && styles.plaqueWide]}>{g.wide ? "SINGLE\nZERO" : "SINGLE ZERO"}</AppText>
      </View>

      <Pressable
        testID="bet-number-0"
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="0 green"
        onPressIn={(e) => showPreview(numberSpot(0, e))}
        onPressOut={() => showPreview(null)}
        onPress={(e) => onPlace(numberSpot(0, e))}
        style={[styles.cell, styles.zero, zeroShape, place(zeroRect)]}
      >
        <Sheen style={zeroShape} />
        {preview.has(0) ? <View pointerEvents="none" style={[styles.preview, zeroShape]} /> : null}
        <AppText style={[styles.numText, { fontSize: numSize * 1.15, lineHeight: numSize * 1.4 }]}>0</AppText>
        {winningNumber === 0 ? <WinPulse reduceMotion={reduceMotion} /> : null}
        {dollyNumber === 0 ? <Dolly /> : null}
      </Pressable>

      {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => {
        const color = pocketColor(n);
        return (
          <Pressable
            key={n}
            testID={`bet-number-${n}`}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`${n} ${color}`}
            onPressIn={(e) => showPreview(numberSpot(n, e))}
            onPressOut={() => showPreview(null)}
            onPress={(e) => onPlace(numberSpot(n, e))}
            style={[styles.cell, { backgroundColor: CELL_FILL[color] }, place(rectOf(g, (colOf(n) - 1) * g.cross, (rowOf(n) - 1) * g.step, g.cross, g.step))]}
          >
            <Sheen />
            {preview.has(n) ? <View pointerEvents="none" style={styles.preview} /> : null}
            <AppText style={[styles.numText, { fontSize: numSize, lineHeight: numSize * 1.25 }]}>{n}</AppText>
            {winningNumber === n ? <WinPulse reduceMotion={reduceMotion} /> : null}
            {dollyNumber === n ? <Dolly /> : null}
          </Pressable>
        );
      })}

      {([1, 2, 3] as const).map((v) =>
        outsideCell(
          spots.column(v),
          rectOf(g, (v - 1) * g.cross, 12 * g.step, g.cross, g.colBet),
          <View style={[StyleSheet.absoluteFill, styles.center]}>
            <AppText style={styles.outsideText}>2 TO 1</AppText>
          </View>,
          `bet-column-${v}`,
          `Column ${v}, pays 2 to 1`,
        ),
      )}

      {([1, 2, 3] as const).map((v) => {
        const rect = rectOf(g, -g.side, (v - 1) * 4 * g.step, g.side, 4 * g.step);
        return outsideCell(spots.dozen(v), rect, printed(`${["1ST", "2ND", "3RD"][v - 1]} 12`, rect), `bet-dozen-${v}`, `${["First", "Second", "Third"][v - 1]} dozen`);
      })}

      {EVEN_ORDER.map((t, i) => {
        const rect = rectOf(g, -2 * g.side, i * 2 * g.step, g.side, 2 * g.step);
        const label =
          t === "red" ? diamond(CELL_FILL.red, "RED", rect.w, rect.h) : t === "black" ? diamond(CELL_FILL.black, "BLACK", rect.w, rect.h) : printed(evenLabels[t], rect);
        return outsideCell(spots.outside(t), rect, label, `bet-${t}`, evenLabels[t]);
      })}

      {/* chips */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {bets.map((b) => {
          const p = spotAnchor(b, g);
          const o = outcomes?.[b.key];
          const state: ChipState = o ? (o.won ? "won" : "lost") : "live";
          return (
            <BetChip
              key={b.key}
              testID={`chip-on-${b.key}`}
              amount={b.amount}
              x={p.x}
              y={p.y}
              size={chipSize}
              state={state}
              profit={o?.profit}
              reduceMotion={reduceMotion}
            />
          );
        })}
      </View>
    </View>
  );
});

const EMPTY: ReadonlySet<number> = new Set();

/** Lacquer: light along the top edge of a box, shade along the bottom. */
const Sheen = memo(function Sheen({ style }: { style?: ViewStyle }) {
  return <LinearGradient pointerEvents="none" colors={["rgba(255,255,255,0.2)", "rgba(255,255,255,0.02)", "rgba(0,0,0,0.26)"]} locations={[0, 0.45, 1]} style={[StyleSheet.absoluteFill, style]} />;
});

function WinPulse({ reduceMotion }: { reduceMotion: boolean }) {
  const o = useSharedValue(1);
  useEffect(() => {
    if (!reduceMotion) {
      o.value = withRepeat(withSequence(withTiming(0.35, { duration: 420 }), withTiming(1, { duration: 420 })), 5, false);
    }
    return () => cancelAnimation(o);
  }, [o, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View pointerEvents="none" style={[styles.winPulse, style]} />;
}

function Dolly() {
  return (
    <View pointerEvents="none" style={styles.dolly} accessibilityLabel="Last winning number">
      <View style={styles.dollyTop} />
    </View>
  );
}

const styles = StyleSheet.create({
  board: {
    borderRadius: 16,
    backgroundColor: "rgba(3,22,15,0.42)",
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.35)",
  },
  cell: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(248,227,163,0.62)",
  },
  cellWon: { borderWidth: 2, borderColor: palette.goldLight, backgroundColor: "rgba(233,196,106,0.2)" },
  zero: { backgroundColor: CELL_FILL.green },
  preview: { ...StyleSheet.absoluteFillObject, borderWidth: 2, borderColor: palette.goldLight, backgroundColor: "rgba(248,227,163,0.3)" },
  numText: { fontFamily: fonts.heavy, fontSize: 16, color: palette.ivory, fontVariant: ["tabular-nums"], includeFontPadding: false },
  center: { alignItems: "center", justifyContent: "center" },
  rotWrap: { position: "absolute", alignItems: "center", justifyContent: "center", transform: [{ rotate: "-90deg" }] },
  // ≥70% gold on felt: printed outside-bet labels must read at a glance.
  outsideText: {
    fontFamily: fonts.displayBlack,
    fontSize: 12.5,
    color: palette.goldLight,
    letterSpacing: 1,
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowRadius: 2,
  },
  diamondStack: { paddingHorizontal: 2 },
  colorWord: { fontFamily: fonts.heavy, fontSize: 9, color: palette.goldLight, letterSpacing: 0.3, textAlign: "center", alignSelf: "stretch" },
  diamond: { transform: [{ scaleY: 1.5 }, { rotate: "45deg" }], borderWidth: 1, borderColor: palette.goldLight },
  plaque: { position: "absolute", alignItems: "center", justifyContent: "center" },
  plaqueWide: { fontSize: 12, lineHeight: 17, textAlign: "center" },
  plaqueText: { fontFamily: fonts.display, fontSize: 8.5, color: "rgba(248,227,163,0.7)", letterSpacing: 0.8 },
  winPulse: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 2.5,
    borderColor: palette.goldLight,
    borderRadius: 5,
    shadowColor: palette.gold,
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  dolly: {
    position: "absolute",
    top: 3,
    right: 5,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: palette.goldDeep,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: palette.goldLight,
  },
  dollyTop: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.ivory },
});
