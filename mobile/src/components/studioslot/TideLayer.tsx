import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Path } from "react-native-svg";
import Animated, { Easing, ZoomIn, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";
import type { TideItem } from "@/services/slotGameEngine";
import type { SlotSummary } from "@/services/slotGames";
import { PrizeToken } from "./SlotArt";

export interface TideState {
  /** 0 while the coins that started it are counted. */
  wave: number;
  items: TideItem[];
  /** How many of `items` have gone into the chest. */
  taken: number;
}
export const WAVE = { rise: 520, fall: 480 } as const;

/** Waves over the board, and what they leave flying up into the chest. Its box is the frame's, and it may draw outside it. */
export function TideLayer({ slot, state, cell, cols, rows, still }: { slot: Pick<SlotSummary, "id" | "art" | "palette" | "names">; state: TideState; cell: number; cols: number; rows: number; still: boolean }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="studio-tide">
      {state.items.map((p, i) => (
        <Item key={`${state.wave}:${p.row}:${p.reel}`} slot={slot} item={p} gone={i < state.taken} cell={cell} toX={(cols * cell) / 2 - (p.reel + 0.5) * cell} toY={-(p.row + 0.5) * cell - 24} still={still} />
      ))}
      {state.wave > 0 && !still ? <Water key={state.wave} width={cols * cell} height={rows * cell} /> : null}
    </View>
  );
}

function Item({ slot, item, gone, cell, toX, toY, still }: { slot: Pick<SlotSummary, "id" | "art" | "palette" | "names">; item: TideItem; gone: boolean; cell: number; toX: number; toY: number; still: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (gone) t.value = still ? 1 : withTiming(1, { duration: 360, easing: Easing.in(Easing.quad) });
  }, [gone, still, t]);
  const fly = useAnimatedStyle(() => ({ opacity: t.value > 0.85 ? (1 - t.value) / 0.15 : 1, transform: [{ translateX: t.value * toX }, { translateY: t.value * toY }, { scale: 1 - t.value * 0.6 }] }));
  return (
    <Animated.View style={[styles.item, { width: cell, height: cell, left: 5 + item.reel * cell, top: 5 + item.row * cell, zIndex: gone ? 2 : 1 }, fly]}>
      <Animated.View entering={still ? undefined : ZoomIn.springify().damping(12)}>
        <PrizeToken slot={slot} symbol={item.symbol} win={item.win} jackpot={item.kind === "fixed"} pearl={item.kind === "pearl"} size={cell * 0.92} />
      </Animated.View>
    </Animated.View>
  );
}

const CREST = 26;
/** Foam and bubbles in the water: across, down (shares of the board) and size in px. */
const FOAM = [[0.08, 0.2, 7], [0.2, 0.52, 5], [0.31, 0.3, 9], [0.44, 0.7, 6], [0.52, 0.16, 5], [0.63, 0.44, 8], [0.74, 0.24, 6], [0.82, 0.62, 10], [0.93, 0.36, 5], [0.14, 0.82, 8], [0.68, 0.86, 6]] as const;
/** One row of humps, `wide` across; `up` starts with a crest, else with a trough. */
function crest(wide: number, humps: number, up: boolean): string {
  const hump = wide / humps;
  return `M 0 ${CREST / 2} ${Array.from({ length: humps }, (_, i) => `Q ${hump * (i + 0.5)} ${(i % 2 === 0) === up ? -8 : CREST + 4} ${hump * (i + 1)} ${CREST / 2}`).join(" ")}`;
}

function Water({ width, height }: { width: number; height: number }) {
  const y = useSharedValue(1);
  const x = useSharedValue(0);
  useEffect(() => {
    y.value = withSequence(withTiming(0, { duration: WAVE.rise, easing: Easing.out(Easing.cubic) }), withDelay(40, withTiming(1, { duration: WAVE.fall, easing: Easing.in(Easing.quad) })));
    x.value = withTiming(1, { duration: WAVE.rise + WAVE.fall, easing: Easing.linear });
  }, [x, y]);
  const front = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * (height + CREST) }, { translateX: -x.value * 70 }] }));
  // The wave behind comes a little earlier, leaves a little later and runs the other way.
  const back = useAnimatedStyle(() => ({ transform: [{ translateY: y.value * (height + CREST + 20) - 16 }, { translateX: x.value * 60 - 70 }] }));
  const wide = width + 80;
  return (
    <View style={[styles.water, { width, height }]}>
      <Animated.View style={[styles.wave, { width: wide, height: height + CREST, opacity: 0.6 }, back]}>
        <Svg width={wide} height={CREST + 6}>
          <Path d={`${crest(wide, 4, true)} L ${wide} ${CREST + 6} L 0 ${CREST + 6} Z`} fill="#8FE3EC" />
        </Svg>
        <LinearGradient colors={["#8FE3EC", "#2A9FC0", "#0A4C74"]} style={styles.deep} />
      </Animated.View>
      <Animated.View style={[styles.wave, { width: wide, height: height + CREST }, front]}>
        <Svg width={wide} height={CREST + 6}>
          <Path d={`${crest(wide, 6, false)} L ${wide} ${CREST + 6} L 0 ${CREST + 6} Z`} fill="rgba(56,186,210,0.94)" />
          <Path d={crest(wide, 6, false)} fill="none" stroke="#F4FFFF" strokeWidth={6} strokeLinecap="round" />
        </Svg>
        <LinearGradient colors={["rgba(56,186,210,0.94)", "rgba(20,135,174,0.92)", "rgba(8,66,104,0.95)"]} style={styles.deep}>
          <Svg width={wide} height={height}>
            {[0.1, 0.26, 0.5].map((at, i) => (
              <Path key={at} d={crest(wide, 5 + i, i % 2 === 0)} transform={`translate(0 ${at * height})`} fill="none" stroke="#DDFBFF" strokeWidth={3 - i * 0.7} strokeDasharray={`${70 - i * 12} ${46 + i * 22}`} strokeLinecap="round" opacity={0.5 - i * 0.12} />
            ))}
            {FOAM.map(([cx, cy, r]) => (
              <Circle key={cx} cx={cx * wide} cy={cy * height} r={r} fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.65)" strokeWidth={1.4} />
            ))}
          </Svg>
        </LinearGradient>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { position: "absolute", alignItems: "center", justifyContent: "center" },
  water: { position: "absolute", left: 5, top: 5, overflow: "hidden", borderRadius: 8, zIndex: 3 },
  wave: { position: "absolute", left: 0, top: -13 },
  deep: { flex: 1, marginTop: -1 },
});
