import React, { memo, useEffect } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { SvgUri } from "react-native-svg";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { AppText } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import { artUrl, type SlotSummary } from "@/services/slotGames";
import { fonts, palette } from "@/theme";

type Slot = Pick<SlotSummary, "id" | "art" | "palette" | "names">;

/** One picture of a slot folder. Browsers draw SVG files themselves; phones need the SVG library. */
export const Art = memo(function Art({ slot, asset, width, height, cover }: { slot: Slot; asset: string; width: number; height: number; cover?: boolean }) {
  const uri = artUrl(slot.id, asset);
  if (slot.art[asset] === "image/svg+xml" && Platform.OS !== "web") {
    return <SvgUri uri={uri} width={width} height={height} preserveAspectRatio={cover ? "xMidYMid slice" : "xMidYMid meet"} />;
  }
  return <Image source={{ uri }} style={{ width, height }} resizeMode={cover ? "cover" : "contain"} fadeDuration={0} accessibilityIgnoresInvertColors />;
});

const words = (id: string) => id.toLowerCase().split("_").map((w) => (w.length === 1 ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1))).join(" ");
/** What the picture shows, or the symbol's own id when the art does not say. */
export const symbolName = (slot: Pick<SlotSummary, "names">, symbol: string): string => words(slot.names[symbol] ?? symbol);

export const SlotSymbol = memo(function SlotSymbol({ slot, symbol, size }: { slot: Slot; symbol: string; size: number }) {
  const asset = `sym_${symbol.toLowerCase()}`;
  if (slot.art[asset]) return <Art slot={slot} asset={asset} width={size} height={size} />;
  return (
    <View style={[styles.plain, { width: size, height: size, borderRadius: size * 0.18 }]}>
      <AppText style={[styles.plainText, { fontSize: size * 0.24, lineHeight: size * 0.3 }]} numberOfLines={2} adjustsFontSizeToFit>
        {symbolName(slot, symbol)}
      </AppText>
    </View>
  );
});

/** A symbol playing its strip of frames, where the game has one. */
export const MovingSymbol = memo(function MovingSymbol({ slot, symbol, size, still }: { slot: Slot & Pick<SlotSummary, "anim">; symbol: string; size: number; still: boolean }) {
  const asset = `anim_sym_${symbol.toLowerCase()}`;
  const strip = slot.anim[asset];
  if (!strip || still) return <SlotSymbol slot={slot} symbol={symbol} size={size} />;
  return <Strip slot={slot} asset={asset} frames={strip.frames} ms={strip.ms} size={size} />;
});

function Strip({ slot, asset, frames, ms, size }: { slot: Slot; asset: string; frames: number; ms: number; size: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(frames, { duration: ms, easing: Easing.linear }), -1);
  }, [t, frames, ms]);
  const step = useAnimatedStyle(() => ({ transform: [{ translateX: -Math.min(frames - 1, Math.floor(t.value)) * size }] }));
  return (
    <View style={{ width: size, height: size, overflow: "hidden" }}>
      <Animated.View style={[{ width: size * frames, height: size }, step]}>
        <Art slot={slot} asset={asset} width={size * frames} height={size} />
      </Animated.View>
    </View>
  );
}

/** A prize on its cell: what it pays, on the game's own token. A pearl adds one to the chest's multiplier. */
export const PrizeToken = memo(function PrizeToken({ slot, symbol, win, jackpot, pearl, size }: { slot: Slot; symbol: string; win: number; jackpot: boolean; pearl?: boolean; size: number }) {
  const token = pearl && slot.art.tide_pearl ? "tide_pearl" : jackpot && slot.art[`jackpot_${symbol.toLowerCase()}`] ? `jackpot_${symbol.toLowerCase()}` : "prize_token";
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={StyleSheet.absoluteFill}>{slot.art[token] ? <Art slot={slot} asset={token} width={size} height={size} /> : <View style={[styles.coin, { borderRadius: size }]} />}</View>
      <View style={styles.tag}>
        {jackpot ? <AppText style={[styles.jackpot, { fontSize: size * 0.17, lineHeight: size * 0.21 }]}>{symbol}</AppText> : null}
        <AppText style={[styles.prize, { fontSize: size * (win >= 10_000 ? 0.2 : 0.27), lineHeight: size * 0.32 }]}>{pearl ? "+1×" : formatCoins(win)}</AppText>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  plain: { backgroundColor: palette.surfaceHi, borderWidth: 1, borderColor: palette.hairlineStrong, alignItems: "center", justifyContent: "center", padding: 4 },
  plainText: { fontFamily: fonts.bold, color: palette.text, textAlign: "center" },
  coin: { flex: 1, backgroundColor: palette.gold, borderWidth: 2, borderColor: palette.goldDeep },
  tag: { alignItems: "center", backgroundColor: "rgba(4,16,26,0.78)", borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1 },
  jackpot: { fontFamily: fonts.heavy, color: palette.goldLight, letterSpacing: 0.5 },
  prize: { fontFamily: fonts.heavy, color: "#FFFFFF" },
});
