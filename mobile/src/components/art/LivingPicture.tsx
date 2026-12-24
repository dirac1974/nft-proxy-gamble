import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from "react-native-reanimated";

/** What moves in the air in front of a picture. */
export type Motes = "embers" | "bubbles" | "stars" | "dust";

interface LivingPictureProps {
  width: number;
  height: number;
  motes?: Motes;
  /** How many. */
  count?: number;
  still: boolean;
  /** The picture, filling the box. */
  children: React.ReactNode;
}

/** A picture that breathes: a slow drift towards the viewer, and a few sparks, bubbles, stars or specks in front of it. */
export function LivingPicture({ width, height, motes, count = 5, still, children }: LivingPictureProps) {
  const t = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(t);
    if (!still) t.value = withRepeat(withTiming(1, { duration: 14_000, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [still, t]);
  const drift = useAnimatedStyle(() => ({ transform: [{ scale: 1 + t.value * 0.07 }, { translateY: t.value * height * -0.012 }] }));
  return (
    <View style={[styles.box, { width, height }]} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, drift]}>{children}</Animated.View>
      {motes && !still ? Array.from({ length: count }, (_, i) => <Mote key={i} i={i} kind={motes} width={width} height={height} />) : null}
    </View>
  );
}

const LOOK = {
  embers: { size: 3, ms: 5200, color: "#FFC15A", glow: "#FF8A2A" },
  bubbles: { size: 8, ms: 7000, color: "rgba(220,250,255,0.16)", glow: "rgba(0,0,0,0)" },
  stars: { size: 2.4, ms: 2600, color: "#FFF6D8", glow: "#BFD4FF" },
  dust: { size: 2.6, ms: 6500, color: "#FFE2A6", glow: "rgba(0,0,0,0)" },
} as const;

function Mote({ i, kind, width, height }: { i: number; kind: Motes; width: number; height: number }) {
  const look = LOOK[kind];
  const size = look.size * (0.7 + ((i * 7) % 5) / 6);
  // Spread by fixed fractions: random ones would jump on every render.
  const x = ((i * 61 + 13) % 100) / 100;
  const y = ((i * 37 + 9) % 100) / 100;
  const ms = look.ms + ((i * 1300) % 2900);
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay((i * 710) % 3600, withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1));
    return () => cancelAnimation(t);
  }, [t, ms, i]);
  const style = useAnimatedStyle(() => {
    const p = t.value;
    if (kind === "stars") return { opacity: Math.sin(p * Math.PI) * 0.95, transform: [{ scale: 0.6 + Math.sin(p * Math.PI) * 0.7 }] };
    const fade = Math.min(1, p * 5, (1 - p) * 2.5) * (kind === "dust" ? 0.5 : 0.85);
    return {
      opacity: fade,
      transform: [
        { translateY: kind === "dust" ? -p * height * 0.18 : -p * height * 0.95 },
        { translateX: (kind === "dust" ? p * width * 0.2 : 0) + Math.sin(p * 9 + i) * 7 },
      ],
    };
  });
  return (
    <Animated.View
      style={[
        { position: "absolute", left: x * width, top: kind === "embers" || kind === "bubbles" ? height : y * height * (kind === "stars" ? 0.6 : 1), width: size, height: size, borderRadius: size, backgroundColor: look.color },
        kind === "bubbles" ? styles.bubble : { shadowColor: look.glow, shadowOpacity: 1, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
  bubble: { borderWidth: 1, borderColor: "rgba(230,255,255,0.85)" },
});
