import React, { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { useCovered, useInSight } from "./moving";

/** What moves in the air in front of a picture. */
export type Motes = "embers" | "bubbles" | "stars" | "dust" | "fireflies";

interface LivingPictureProps {
  width: number;
  height: number;
  motes?: Motes;
  /** How many. */
  count?: number;
  /** The slow zoom. Leave it off for a picture as large as the screen: every frame would redraw all of it. */
  drift?: boolean;
  still: boolean;
  /** The picture, filling the box. */
  children: React.ReactNode;
}

const LOOP_MS = 28_000;
const LOOPS = 1000;

/**
 * A picture that breathes: a slow drift towards the viewer, and a few sparks, bubbles, stars or specks in front of it. One
 * clock drives all of it, and it stops while the picture is out of sight.
 */
export function LivingPicture({ width, height, motes, count = 5, drift = true, still, children }: LivingPictureProps) {
  const box = useRef<View>(null);
  const seen = useInSight(box);
  const covered = useCovered();
  const moving = seen && !covered && !still;
  const t = useSharedValue(0); // in loops; keeps its value while stopped, so nothing jumps
  useEffect(() => {
    if (!moving) return;
    t.value = withTiming(t.value + LOOPS, { duration: LOOPS * LOOP_MS, easing: Easing.linear });
    return () => cancelAnimation(t);
  }, [moving, t]);
  const zoom = useAnimatedStyle(() => {
    if (!drift) return {};
    const p = (1 - Math.cos(t.value * 2 * Math.PI)) / 2;
    return { transform: [{ scale: 1 + p * 0.07 }, { translateY: p * height * -0.012 }] };
  });
  return (
    <View ref={box} collapsable={false} style={[styles.box, { width, height }]} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, zoom]}>{children}</Animated.View>
      {motes && moving ? Array.from({ length: count }, (_, i) => <Mote key={i} i={i} t={t} kind={motes} width={width} height={height} />) : null}
    </View>
  );
}

// `halo` is a second, larger circle. A blurred shadow would look much the same and cost far more on an iPhone.
const LOOK = {
  embers: { size: 3, ms: 5200, color: "#FFC15A", halo: "rgba(255,138,42,0.3)" },
  bubbles: { size: 8, ms: 7000, color: "rgba(220,250,255,0.16)", halo: null },
  stars: { size: 2.4, ms: 2600, color: "#FFF6D8", halo: "rgba(191,212,255,0.28)" },
  fireflies: { size: 3.4, ms: 6000, color: "#F2FFA8", halo: "rgba(196,255,92,0.3)" },
  dust: { size: 2.6, ms: 6500, color: "#FFE2A6", halo: null },
} as const;

function Mote({ i, t, kind, width, height }: { i: number; t: SharedValue<number>; kind: Motes; width: number; height: number }) {
  const look = LOOK[kind];
  const floats = kind === "dust" || kind === "fireflies"; // the others rise, or stay
  const size = look.size * (0.7 + ((i * 7) % 5) / 6);
  // Spread by fixed fractions: random ones would jump on every render.
  const x = ((i * 61 + 13) % 100) / 100;
  const y = ((i * 37 + 9) % 100) / 100;
  const pace = LOOP_MS / (look.ms + ((i * 1300) % 2900));
  const start = ((i * 43) % 100) / 100;
  const style = useAnimatedStyle(() => {
    const p = (t.value * pace + start) % 1;
    if (kind === "stars") return { opacity: Math.sin(p * Math.PI) * 0.95, transform: [{ scale: 0.6 + Math.sin(p * Math.PI) * 0.7 }] };
    const fade = Math.min(1, p * 5, (1 - p) * 2.5) * (kind === "dust" ? 0.5 : kind === "fireflies" ? 0.55 + Math.sin(p * 22 + i) * 0.45 : 0.85);
    return {
      opacity: fade,
      transform: [
        { translateY: floats ? -p * height * 0.18 : -p * height * 0.95 },
        { translateX: (floats ? p * width * 0.2 : 0) + Math.sin(p * 9 + i) * 7 },
      ],
    };
  });
  const top = kind === "embers" || kind === "bubbles" ? height : y * height * (kind === "stars" ? 0.6 : 1);
  return (
    <Animated.View
      style={[
        { position: "absolute", left: x * width, top, width: size, height: size, borderRadius: size, backgroundColor: look.color },
        kind === "bubbles" && styles.bubble,
        style,
      ]}
    >
      {look.halo ? (
        <View style={{ position: "absolute", top: -size, left: -size, width: size * 3, height: size * 3, borderRadius: size * 1.5, backgroundColor: look.halo }} />
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "hidden" },
  bubble: { borderWidth: 1, borderColor: "rgba(230,255,255,0.85)" },
});
