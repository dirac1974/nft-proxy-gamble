import React, { memo, useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { LivingPicture, type Motes } from "@/components/art/LivingPicture";
import type { SlotSummary } from "@/services/slotGames";
import { Art } from "./SlotArt";

const AIR: readonly string[] = ["bubbles", "embers", "fireflies"] satisfies Motes[];
/** What floats in front of a game's pictures. */
export const airOf = (slot: Pick<SlotSummary, "ambient">): Motes | undefined => (slot.ambient && AIR.includes(slot.ambient) ? (slot.ambient as Motes) : undefined);

/** The scenery behind the reels, and whatever lives in it. The picture itself stands still: it is as large as the screen. */
export const Scenery = memo(function Scenery({ slot, asset, width, height, still }: { slot: Pick<SlotSummary, "id" | "art" | "palette" | "names" | "ambient">; asset: string; width: number; height: number; still: boolean }) {
  const air = airOf(slot);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View key={asset} entering={still ? undefined : FadeIn.duration(600)} exiting={still ? undefined : FadeOut.duration(600)} style={StyleSheet.absoluteFill}>
        <LivingPicture width={width} height={height} motes={air} count={11} drift={false} still={still}>
          <Art slot={slot} asset={asset} width={width} height={height} cover />
        </LivingPicture>
      </Animated.View>
      {air === "bubbles" && !still ? (
        <>
          <Ray left={width * 0.18} width={width * 0.16} height={height} ms={7000} />
          <Ray left={width * 0.52} width={width * 0.1} height={height} ms={9500} />
        </>
      ) : null}
    </View>
  );
});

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
  ray: { position: "absolute", top: -10 },
});
