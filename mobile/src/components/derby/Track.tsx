import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, cancelAnimation, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import Svg, { Line } from "react-native-svg";
import { Picture } from "@/components/art/Picture";
import { palette } from "@/theme";
import { HORSES } from "@/services/derbyFair";
import { Horse, Shadow } from "./Horse";
import { RACE_MS, lapsAt, racePlan, trackPoint, type HorsePlan } from "./race";

export const TRACK_RATIO = 0.56;

interface TrackProps {
  width: number;
  /** Finishing order of the race on show, or null at the gate. */
  finish: readonly number[] | null;
  salt: number;
  running: boolean;
  /** Drawn in the infield. */
  children?: React.ReactNode;
}

const AT_GATE: HorsePlan = { home: 1, sway: 0, beats: 1, phase: 0, runOut: 0 };

export function Track({ width, finish, salt, running, children }: TrackProps) {
  const h = width * TRACK_RATIO;
  const t = useSharedValue(0);
  const plan = useMemo(() => (finish ? racePlan(finish, salt) : null), [finish, salt]);

  useEffect(() => {
    cancelAnimation(t);
    if (!plan) t.value = 0;
    else if (!running) t.value = 1;
    else {
      t.value = 0;
      t.value = withTiming(1, { duration: RACE_MS, easing: Easing.linear });
    }
  }, [plan, running, t]);

  const post = trackPoint(0, -0.8, width, h);
  const postOut = trackPoint(0, HORSES - 0.2, width, h);
  const horse = width * 0.175;
  return (
    <View style={{ width, height: h, marginTop: width * 0.03 }} testID="derby-track">
      <Picture id="track" width={width} height={h} style={styles.ground} />
      <Svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} style={StyleSheet.absoluteFill}>
        <Line x1={post.x} y1={post.y} x2={postOut.x} y2={postOut.y} stroke="rgba(255,255,255,0.85)" strokeWidth={Math.max(2, width * 0.006)} />
      </Svg>
      <View style={[styles.infield, { left: width * 0.2, right: width * 0.2, top: h * 0.22, bottom: h * 0.22 }]} pointerEvents="none">
        {children}
      </View>
      {Array.from({ length: HORSES }, (_, i) => (
        <Runner key={i} n={i + 1} t={t} plan={plan?.[i] ?? AT_GATE} w={width} h={h} size={horse} running={running} />
      ))}
      <View style={[styles.post, { left: post.x - 1.5, top: post.y - h * 0.16, height: h * 0.16 }]} pointerEvents="none">
        <View style={styles.finial} />
      </View>
    </View>
  );
}

function Runner({ n, t, plan, w, h, size, running }: { n: number; t: SharedValue<number>; plan: HorsePlan; w: number; h: number; size: number; running: boolean }) {
  const lane = n - 1;
  const move = useAnimatedStyle(() => {
    const p = trackPoint(lapsAt(plan, t.value), lane, w, h);
    return {
      zIndex: Math.round(p.y),
      transform: [{ translateX: p.x - size / 2 }, { translateY: p.y - size * 0.6 }, { scale: p.scale }],
    };
  });
  const [galloping, setGalloping] = useState(false);
  useAnimatedReaction(
    () => running && t.value > 0 && t.value < 0.985,
    (on, was) => {
      if (on !== was) runOnJS(setGalloping)(on);
    },
    [running],
  );
  // Turns to face the way it runs, and rocks like a tin horse on a rod.
  const pose = useAnimatedStyle(() => {
    const laps = lapsAt(plan, t.value);
    const { heading } = trackPoint(laps, lane, w, h);
    const width = Math.max(0.5, Math.min(1, Math.abs(heading) * 1.8));
    const rock = running && t.value < 1 ? Math.sin(laps * 95 + lane * 1.3) : 0;
    return {
      transform: [{ scaleX: heading < 0 ? -width : width }, { translateY: rock * size * 0.02 }, { rotate: `${rock * 2}deg` }],
    };
  });
  return (
    <Animated.View style={[styles.runner, move]} pointerEvents="none">
      <View style={{ position: "absolute", top: size * 0.545, left: 0 }}>
        <Shadow size={size} />
      </View>
      <Animated.View style={pose}>
        <Horse n={n} size={size} running={galloping} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  runner: { position: "absolute", left: 0, top: 0 },
  ground: { position: "absolute", borderRadius: 16, borderWidth: 1, borderColor: "rgba(233,196,106,0.45)" },
  infield: { position: "absolute", alignItems: "center", justifyContent: "center" },
  post: { position: "absolute", width: 3, backgroundColor: "#F5F1E8", borderRadius: 2, zIndex: 1 },
  finial: { position: "absolute", top: -6, left: -3.5, width: 10, height: 10, borderRadius: 5, backgroundColor: palette.ruby, borderWidth: 1.5, borderColor: "#F5F1E8" },
});
