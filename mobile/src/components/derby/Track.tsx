import React, { useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import Svg, { Circle, Defs, Ellipse, G, Line, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { useSvgId } from "@/components/ui/svgId";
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

/** x and y as shares of the track, then size. */
const SHRUBS = [[0.24, 0.44, 0.016], [0.29, 0.6, 0.021], [0.4, 0.27, 0.014], [0.6, 0.26, 0.016], [0.71, 0.4, 0.02], [0.76, 0.55, 0.015], [0.42, 0.74, 0.016]] as const;

const AT_GATE: HorsePlan = { home: 1, sway: 0, beats: 1, phase: 0, runOut: 0 };

export function Track({ width, finish, salt, running, children }: TrackProps) {
  const h = width * TRACK_RATIO;
  const uid = useSvgId();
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
  const horse = width * 0.165;
  return (
    <View style={{ width, height: h, marginTop: width * 0.03 }} testID="derby-track">
      <Svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={`${uid}dirt`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#7A5532" />
            <Stop offset="1" stopColor="#B07F4C" />
          </LinearGradient>
          <RadialGradient id={`${uid}turf`} cx="50%" cy="70%" r="70%">
            <Stop offset="0" stopColor="#2E8B57" />
            <Stop offset="1" stopColor="#14563A" />
          </RadialGradient>
        </Defs>
        <Rect x={0} y={0} width={width} height={h} rx={14} fill="#0B3A2A" />
        <Ellipse cx={width / 2} cy={h * 0.5} rx={width * 0.492} ry={h * 0.488} fill="#F5F1E8" />
        <Ellipse cx={width / 2} cy={h * 0.5} rx={width * 0.485} ry={h * 0.475} fill={`url(#${uid}dirt)`} />
        {/* the slots the horses run in */}
        {Array.from({ length: HORSES }, (_, lane) => (
          <Ellipse
            key={lane}
            cx={width / 2}
            cy={h * 0.5}
            rx={(width / 2) * (0.73 + lane * 0.04)}
            ry={(h / 2) * (0.71 + lane * 0.04)}
            fill="none"
            stroke="rgba(40,22,8,0.45)"
            strokeWidth={1.1}
          />
        ))}
        <Ellipse cx={width / 2} cy={h * 0.5} rx={width * 0.338} ry={h * 0.325} fill="#F5F1E8" />
        <Ellipse cx={width / 2} cy={h * 0.5} rx={width * 0.331} ry={h * 0.312} fill={`url(#${uid}turf)`} />
        {/* mown stripes and shrubs on the infield */}
        {[0.27, 0.2, 0.13].map((r) => (
          <Ellipse key={r} cx={width / 2} cy={h * 0.5} rx={width * r} ry={h * r * 0.94} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={width * 0.022} />
        ))}
        {SHRUBS.map(([x, y, r]) => (
          <G key={`${x}-${y}`}>
            <Ellipse cx={width * x} cy={h * y + width * r * 0.7} rx={width * r * 1.2} ry={width * r * 0.35} fill="rgba(0,0,0,0.22)" />
            <Circle cx={width * (x - r * 0.6)} cy={h * y + width * r * 0.2} r={width * r * 0.7} fill="#1C6B3F" />
            <Circle cx={width * (x + r * 0.6)} cy={h * y + width * r * 0.2} r={width * r * 0.75} fill="#1F7646" />
            <Circle cx={width * x} cy={h * y - width * r * 0.25} r={width * r * 0.85} fill="#2A8F57" />
          </G>
        ))}
        <Line x1={post.x} y1={post.y + h * 0.03} x2={postOut.x} y2={postOut.y + h * 0.03} stroke="#FFFFFF" strokeWidth={3} strokeDasharray="4,3" />
      </Svg>
      <View style={[styles.infield, { left: width * 0.2, right: width * 0.2, top: h * 0.22, bottom: h * 0.22 }]} pointerEvents="none">
        {children}
      </View>
      {Array.from({ length: HORSES }, (_, i) => (
        <Runner key={i} n={i + 1} t={t} plan={plan?.[i] ?? AT_GATE} w={width} h={h} size={horse} running={running} />
      ))}
      <View style={[styles.post, { left: post.x - 1.5, top: post.y - h * 0.13, height: h * 0.16 }]} pointerEvents="none">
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
      transform: [{ translateX: p.x - size / 2 }, { translateY: p.y - size * 0.56 }, { scale: p.scale }],
    };
  });
  // Turns to face the way it runs, and rocks like a tin horse on a rod.
  const pose = useAnimatedStyle(() => {
    const laps = lapsAt(plan, t.value);
    const { heading } = trackPoint(laps, lane, w, h);
    const width = Math.max(0.5, Math.min(1, Math.abs(heading) * 1.8));
    const rock = running && t.value < 1 ? Math.sin(laps * 95 + lane * 1.3) : 0;
    return {
      transform: [{ scaleX: heading < 0 ? -width : width }, { translateY: rock * size * 0.03 }, { rotate: `${rock * 5}deg` }],
    };
  });
  return (
    <Animated.View style={[styles.runner, move]} pointerEvents="none">
      <View style={{ position: "absolute", top: size * 0.58, left: 0 }}>
        <Shadow size={size} />
      </View>
      <Animated.View style={pose}>
        <Horse n={n} size={size} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  runner: { position: "absolute", left: 0, top: 0 },
  infield: { position: "absolute", alignItems: "center", justifyContent: "center" },
  post: { position: "absolute", width: 3, backgroundColor: "#F5F1E8", borderRadius: 2, zIndex: 1 },
  finial: { position: "absolute", top: -6, left: -3.5, width: 10, height: 10, borderRadius: 5, backgroundColor: palette.ruby, borderWidth: 1.5, borderColor: "#F5F1E8" },
});
