import React, { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeIn, FadeOut, ZoomIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { AppText } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import type { SlotGame } from "@/services/slotGameEngine";
import type { SlotSummary } from "@/services/slotGames";
import { fonts, palette, radius, spacing } from "@/theme";
import { Art } from "./SlotArt";
import { useCountUp } from "./useCountUp";

export interface TopPrize {
  symbol: string;
  x: number;
}
/** The fixed top prizes of the coin feature, biggest first. */
export const topPrizes = (game: SlotGame): TopPrize[] =>
  [...(game.hold?.prizes.filter((p) => p.jackpot && p.weight > 0) ?? []).map((p) => ({ symbol: p.symbol, x: p.x })), ...(game.tide?.prizes.filter((p) => p.kind === "fixed" && p.weight > 0) ?? []).map((p) => ({ symbol: p.symbol, x: p.value }))].sort((a, b) => b.x - a.x);

const TIERS: [string, string][] = [
  ["#B3202E", "#5C0B16"],
  ["#7A3FC0", "#371463"],
  ["#1F6FC4", "#0B3266"],
  ["#1E9465", "#0A4A32"],
];
const title = (s: string) => s[0]! + s.slice(1).toLowerCase();

/** Always on show above the reels, worth what the next spin could pay. */
export function PrizeRow({ prizes, bet, rows, small, hit, still }: { prizes: TopPrize[]; bet: number; rows: number; small: boolean; hit: string | null; still: boolean }) {
  const plates = prizes.map((p, i) => <Plate key={p.symbol} name={title(p.symbol)} amount={p.x * bet} colors={TIERS[Math.min(i, TIERS.length - 1)]!} compact={small} lit={hit === p.symbol} still={still} />);
  return (
    <View style={styles.prizes} testID="studio-prizes" accessibilityLabel={`Top prizes: ${prizes.map((p) => `${title(p.symbol)} ${p.x * bet} coins`).join(", ")}`} accessible>
      {rows === 1 ? (
        <View style={styles.prizeLine}>{plates}</View>
      ) : (
        <>
          <View style={styles.prizeLine}>{plates.slice(0, 1)}</View>
          <View style={styles.prizeLine}>{plates.slice(1)}</View>
        </>
      )}
    </View>
  );
}

function Plate({ name, amount, colors, compact, lit, still }: { name: string; amount: number; colors: [string, string]; compact: boolean; lit: boolean; still: boolean }) {
  const glow = useSharedValue(0);
  useEffect(() => {
    glow.value = lit ? (still ? 1 : withRepeat(withSequence(withTiming(1, { duration: 160 }), withTiming(0.2, { duration: 160 })), 6)) : withTiming(0, { duration: 200 });
  }, [lit, still, glow]);
  const light = useAnimatedStyle(() => ({ opacity: glow.value * 0.75 }));
  return (
    <View style={[styles.plate, compact && styles.plateCompact]}>
      <LinearGradient colors={colors} style={StyleSheet.absoluteFill} />
      <Animated.View style={[StyleSheet.absoluteFill, styles.plateLight, light]} />
      <AppText style={[styles.plateName, compact && styles.plateNameCompact]}>{name}</AppText>
      <AppText style={[styles.plateAmount, compact && styles.plateAmountCompact]} numberOfLines={1} adjustsFontSizeToFit>
        {formatCoins(amount)}
      </AppText>
    </View>
  );
}

export interface FeatureState {
  counter: string;
  /** Rising tide: what the chest holds. */
  chest?: { coins: number; multiplier: number; fixed: number };
  note?: string | null;
}

/** The strip between the prizes and the reels: the game's name, then whatever a feature is counting. */
export function FeatureBar({ slot, state, height, still }: { slot: Pick<SlotSummary, "id" | "art" | "palette" | "names" | "title">; state: FeatureState | null; height: number; still: boolean }) {
  const small = height < 40;
  if (!state)
    return (
      <View style={[styles.bar, { height }]}>
        <AppText style={[styles.name, small && styles.nameSmall]} numberOfLines={1} adjustsFontSizeToFit>
          {slot.title}
        </AppText>
      </View>
    );
  return (
    <Animated.View entering={still ? undefined : FadeIn.duration(200)} style={[styles.bar, styles.barOn, { height }]}>
      <AppText style={[styles.counter, small && styles.counterSmall]} accessibilityLiveRegion="polite" testID="studio-counter" numberOfLines={1}>
        {state.counter}
      </AppText>
      {state.chest ? <Chest slot={slot} {...state.chest} height={height} still={still} /> : state.note ? <AppText style={styles.note}>{state.note}</AppText> : null}
    </Animated.View>
  );
}

function Chest({ slot, coins, multiplier, fixed, height, still }: { slot: Pick<SlotSummary, "id" | "art" | "palette" | "names">; coins: number; multiplier: number; fixed: number; height: number; still: boolean }) {
  const bump = useSharedValue(1);
  useEffect(() => {
    if (!still) bump.value = withSequence(withTiming(1.18, { duration: 80 }), withTiming(1, { duration: 160 }));
  }, [coins, multiplier, fixed, still, bump]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));
  return (
    <Animated.View style={[styles.chest, style]} accessible accessibilityLabel={`Chest ${coins} coins times ${multiplier}${fixed ? ` plus ${fixed}` : ""}`} testID="studio-chest">
      {slot.art.tide_chest ? <Art slot={slot} asset="tide_chest" width={height - 2} height={height - 2} /> : null}
      <AppText style={styles.chestCoins}>{formatCoins(coins)}</AppText>
      <View style={[styles.times, multiplier > 1 && styles.timesOn]}>
        <AppText style={[styles.timesText, multiplier > 1 && styles.timesTextOn]}>×{multiplier}</AppText>
      </View>
      {fixed ? <AppText style={styles.fixed}>+{formatCoins(fixed)}</AppText> : null}
    </Animated.View>
  );
}

export interface CardState {
  title: string;
  sub?: string | null;
  /** Counted up when given. */
  amount?: number;
  button: string;
}

/** Announces a feature and sums it up. The game goes on by itself after a while. */
export function FeatureCard({ card, colors, onNext, still }: { card: CardState; colors: [string, string]; onNext: () => void; still: boolean }) {
  const shown = useCountUp(card.amount ?? null, still ? 0 : 1600, true);
  return (
    <Animated.View entering={still ? undefined : FadeIn.duration(220)} exiting={still ? undefined : FadeOut.duration(220)} style={styles.veil} pointerEvents="box-none" testID="studio-card">
      <Animated.View entering={still ? undefined : ZoomIn.springify().damping(13)} style={styles.card} accessibilityRole="alert">
        <LinearGradient colors={colors} style={StyleSheet.absoluteFill} />
        <AppText style={styles.cardTitle} align="center" numberOfLines={2} adjustsFontSizeToFit>
          {card.title}
        </AppText>
        {shown !== null ? <AppText style={styles.cardAmount}>{formatCoins(shown)}</AppText> : null}
        {card.sub ? (
          <AppText variant="bodySmall" align="center" style={styles.cardSub}>
            {card.sub}
          </AppText>
        ) : null}
        <Pressable onPress={onNext} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.8 }]} accessibilityRole="button" testID="studio-card-next">
          <AppText style={styles.ctaText}>{card.button}</AppText>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  prizes: { alignSelf: "stretch", gap: 4, maxWidth: 760, width: "100%", marginHorizontal: "auto", paddingHorizontal: spacing.sm },
  prizeLine: { flexDirection: "row", gap: 4 },
  plate: { flex: 1, height: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: radius.sm, overflow: "hidden", borderWidth: 1.5, borderColor: palette.gold, paddingHorizontal: 6 },
  plateCompact: { height: 28 },
  plateLight: { backgroundColor: "#FFF3C4" },
  plateName: { fontFamily: fonts.displayBlack, fontSize: 11, lineHeight: 16, color: palette.goldLight, letterSpacing: 0.6 },
  plateNameCompact: { fontSize: 10, lineHeight: 14 },
  plateAmount: { flexShrink: 1, fontFamily: fonts.heavy, fontSize: 16, lineHeight: 22, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  plateAmountCompact: { fontSize: 13, lineHeight: 18 },
  bar: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.s12, paddingHorizontal: spacing.sm },
  barOn: { alignSelf: "center", backgroundColor: "rgba(4,14,26,0.86)", borderRadius: radius.pill, borderWidth: 1, borderColor: "rgba(233,196,106,0.6)", paddingHorizontal: spacing.md },
  name: { fontFamily: fonts.displayBlack, fontSize: 24, lineHeight: 32, color: palette.goldLight, letterSpacing: 1.5, textShadowColor: "rgba(0,10,20,0.95)", textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 6 },
  nameSmall: { fontSize: 16, lineHeight: 22 },
  counter: { fontFamily: fonts.heavy, fontSize: 16, lineHeight: 22, color: "#FFFFFF" },
  counterSmall: { fontSize: 13, lineHeight: 18 },
  note: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 16, color: palette.goldLight },
  chest: { flexDirection: "row", alignItems: "center", gap: 6 },
  chestCoins: { fontFamily: fonts.heavy, fontSize: 18, lineHeight: 24, color: palette.goldLight, fontVariant: ["tabular-nums"] },
  times: { borderRadius: radius.pill, paddingHorizontal: 7, backgroundColor: "rgba(255,255,255,0.12)" },
  timesOn: { backgroundColor: "#F3E9FF" },
  timesText: { fontFamily: fonts.heavy, fontSize: 14, lineHeight: 20, color: palette.textDim },
  timesTextOn: { color: "#5B2A9C" },
  fixed: { fontFamily: fonts.heavy, fontSize: 14, lineHeight: 20, color: "#FF9AA5" },
  veil: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(2,8,16,0.62)", padding: spacing.md, zIndex: 5 },
  card: { width: "100%", maxWidth: 360, alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, overflow: "hidden", borderWidth: 2, borderColor: palette.gold },
  cardTitle: { fontFamily: fonts.displayBlack, fontSize: 28, lineHeight: 36, color: palette.goldLight, letterSpacing: 1 },
  cardAmount: { fontFamily: fonts.heavy, fontSize: 40, lineHeight: 48, color: "#FFFFFF", fontVariant: ["tabular-nums"] },
  cardSub: { color: palette.text },
  cta: { minHeight: 48, justifyContent: "center", paddingHorizontal: spacing.xl, borderRadius: radius.pill, backgroundColor: palette.gold },
  ctaText: { fontFamily: fonts.heavy, fontSize: 16, lineHeight: 22, color: palette.goldInk },
});
