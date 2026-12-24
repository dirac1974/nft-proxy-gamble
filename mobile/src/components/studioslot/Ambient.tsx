import React, { memo, useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from "react-native-reanimated";
import type { SlotSummary } from "@/services/slotGames";
import { Art } from "./SlotArt";

/** The scenery behind the reels: a slow drift, and whatever lives in it. */
export const Scenery = memo(function Scenery({ slot, asset, width, height, still }: { slot: Pick<SlotSummary, "id" | "art" | "palette" | "names" | "ambient">; asset: string; width: number; height: number; still: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = still ? 0 : withRepeat(withTiming(1, { duration: 22_000, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [still, t]);
  const drift = useAnimatedStyle(() => ({ transform: [{ scale: 1 + t.value * 0.06 }, { translateY: t.value * -6 }] }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View key={asset} entering={still ? undefined : FadeIn.duration(600)} exiting={still ? undefined : FadeOut.duration(600)} style={[StyleSheet.absoluteFill, drift]}>
        <Art slot={slot} asset={asset} width={width} height={height} cover />
      </Animated.View>
      {slot.ambient === "bubbles" && !still ? (
        <>
          <Ray left={width * 0.18} width={width * 0.16} height={height} ms={7000} />
          <Ray left={width * 0.52} width={width * 0.1} height={height} ms={9500} />
          {BUBBLES.map((b, i) => (
            <Bubble key={i} {...b} width={width} height={height} />
          ))}
        </>
      ) : null}
    </View>
  );
});

// Spread by hand-picked fractions: random ones would jump on every render.
const BUBBLES = Array.from({ length: 11 }, (_, i) => ({ x: ((i * 37) % 100) / 100, size: 5 + ((i * 13) % 12), ms: 7000 + ((i * 1700) % 6000), delay: (i * 830) % 6000 }));

function Bubble({ x, size, ms, delay, width, height }: { x: number; size: number; ms: number; delay: number; width: number; height: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1));
  }, [t, ms, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, t.value * 6, (1 - t.value) * 6) * 0.55,
    transform: [{ translateY: -t.value * (height + size) }, { translateX: Math.sin(t.value * 14 + x * 6) * 8 }],
  }));
  return <Animated.View style={[styles.bubble, { width: size, height: size, borderRadius: size, left: x * width, top: height }, style]} />;
}

function Ray({ left, width, height, ms }: { left: number; width: number; height: number; ms: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [t, ms]);
  const style = useAnimatedStyle(() => ({ opacity: 0.1 + t.value * 0.3, transform: [{ skewX: "-16deg" }, { translateX: t.value * 24 }] }));
  return (
    <Animated.View style={[styles.ray, { left, width, height: height * 0.8 }, style]}>
      <LinearGradient colors={["rgba(214,255,250,0.55)", "rgba(214,255,250,0)"]} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bubble: { position: "absolute", borderWidth: 1, borderColor: "rgba(230,255,255,0.9)", backgroundColor: "rgba(200,250,255,0.18)" },
  ray: { position: "absolute", top: -10 },
});
