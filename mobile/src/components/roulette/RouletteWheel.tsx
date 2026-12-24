import React, { forwardRef, useEffect, useImperativeHandle } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  runOnUI,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Picture } from "@/components/art/Picture";
import { palette } from "@/theme";
import { DROP_FRACTION, landingPlan, mod360, pocketIndex } from "./rouletteModel";

// Distances are on a 280-unit canvas and scaled to `size`. The pictures are painted to the same measure: bowl rim 124,
// ball track 104 to 124, numbers 86 to 104, pockets 68 to 86, and pocket k of WHEEL_ORDER at k * POCKET_DEG.
const BASE = 280;
const R_TRACK_BALL = 117;
const R_DEFLECT = 109;
const R_POCKET_BALL = 77;

// deg per ms
const WHEEL_SPEED = 360 / 2600;
const BALL_SPEED = 360 / 650;
const IDLE_MS_PER_TURN = 60000;

export interface RouletteWheelHandle {
  /** Launch the ball and spin at constant speed while the server resolves. */
  preSpin(): void;
  /** Decelerate so the ball comes to rest in `winningNumber`'s pocket. Returns drop time (ms). */
  land(winningNumber: number, durationMs: number): number;
  /** Stop without landing (request failed). */
  abort(): void;
}

interface RouletteWheelProps {
  size: number;
  idle?: boolean;
}

function startIdle(rot: SharedValue<number>) {
  "worklet";
  const from = mod360(rot.value);
  rot.value = from;
  rot.value = withRepeat(
    withTiming(from + 360, { duration: IDLE_MS_PER_TURN, easing: Easing.linear }),
    -1,
    false,
  );
}

export const RouletteWheel = forwardRef<RouletteWheelHandle, RouletteWheelProps>(function RouletteWheel(
  { size, idle = true },
  ref,
) {
  const k = size / BASE;
  const wheelRot = useSharedValue(0);
  const ballRot = useSharedValue(0);
  const ballOffset = useSharedValue(0); // ball = wheel + offset while seated in a pocket
  const seated = useSharedValue(1);
  const ballR = useSharedValue(R_POCKET_BALL);
  const idleOn = useSharedValue(idle ? 1 : 0);

  useEffect(() => {
    idleOn.value = idle ? 1 : 0;
    runOnUI((on: boolean) => {
      "worklet";
      if (on) startIdle(wheelRot);
      else cancelAnimation(wheelRot);
    })(idle);
  }, [idle, idleOn, wheelRot]);

  useImperativeHandle(
    ref,
    () => ({
      preSpin() {
        runOnUI(() => {
          "worklet";
          cancelAnimation(wheelRot);
          cancelAnimation(ballRot);
          const bAbs = seated.value >= 0.5 ? wheelRot.value + ballOffset.value : ballRot.value;
          const w = mod360(wheelRot.value);
          const b = mod360(bAbs);
          wheelRot.value = w;
          ballRot.value = b;
          seated.value = 0;
          wheelRot.value = withRepeat(
            withTiming(w + 360, { duration: 360 / WHEEL_SPEED, easing: Easing.linear }),
            -1,
            false,
          );
          ballRot.value = withRepeat(
            withTiming(b - 360, { duration: 360 / BALL_SPEED, easing: Easing.linear }),
            -1,
            false,
          );
          ballR.value = withTiming(R_TRACK_BALL, { duration: 260, easing: Easing.out(Easing.quad) });
        })();
      },
      land(winningNumber: number, durationMs: number) {
        const idx = pocketIndex(winningNumber);
        runOnUI((pIdx: number, T: number) => {
          "worklet";
          cancelAnimation(wheelRot);
          cancelAnimation(ballRot);
          cancelAnimation(ballR);
          const w0 = wheelRot.value;
          const b0 = seated.value >= 0.5 ? wheelRot.value + ballOffset.value : ballRot.value;
          ballRot.value = b0;
          seated.value = 0;
          const plan = landingPlan(w0, b0, pIdx, T, WHEEL_SPEED, BALL_SPEED);
          const d = plan.dropAt;
          ballOffset.value = plan.ballOffset;
          wheelRot.value = withTiming(
            plan.wheelEnd,
            { duration: T, easing: Easing.out(Easing.cubic) },
            (finished) => {
              if (finished && idleOn.value === 1) startIdle(wheelRot);
            },
          );
          ballRot.value = withTiming(plan.ballEnd, { duration: d, easing: Easing.out(Easing.cubic) });
          seated.value = withDelay(d, withTiming(1, { duration: 0 }));
          const lead = Math.min(150, d * 0.15);
          ballR.value = withSequence(
            withTiming(R_TRACK_BALL, { duration: lead }),
            withDelay(d * 0.6 - lead, withTiming(R_DEFLECT - 4, { duration: d * 0.3, easing: Easing.in(Easing.quad) })),
            withTiming(R_POCKET_BALL, { duration: d * 0.1, easing: Easing.out(Easing.quad) }),
            withTiming(R_POCKET_BALL + 3.5, { duration: 90 }),
            withTiming(R_POCKET_BALL, { duration: 140, easing: Easing.in(Easing.quad) }),
          );
        })(idx, durationMs);
        return durationMs * DROP_FRACTION;
      },
      abort() {
        runOnUI(() => {
          "worklet";
          cancelAnimation(wheelRot);
          cancelAnimation(ballRot);
          const w0 = wheelRot.value;
          const b0 = seated.value >= 0.5 ? wheelRot.value + ballOffset.value : ballRot.value;
          ballRot.value = b0;
          seated.value = 0;
          wheelRot.value = withTiming(
            w0 + (WHEEL_SPEED * 900) / 3,
            { duration: 900, easing: Easing.out(Easing.cubic) },
            (finished) => {
              if (finished && idleOn.value === 1) startIdle(wheelRot);
            },
          );
          ballRot.value = withTiming(b0 - (BALL_SPEED * 900) / 3, { duration: 900, easing: Easing.out(Easing.cubic) });
        })();
      },
    }),
    [wheelRot, ballRot, ballOffset, seated, ballR, idleOn],
  );

  const rotorStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${wheelRot.value}deg` }] }));
  const ballOrbitStyle = useAnimatedStyle(() => {
    const a = seated.value >= 0.5 ? wheelRot.value + ballOffset.value : ballRot.value;
    return { transform: [{ rotate: `${a}deg` }] };
  });
  const ballStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -ballR.value * k }] }));

  const ballSize = Math.max(5, 11 * k);
  return (
    <View
      style={{ width: size, height: size }}
      accessibilityRole="image"
      accessibilityLabel="European roulette wheel"
      pointerEvents="none"
    >
      <View style={[styles.shadow, { width: size, height: size, borderRadius: size / 2 }]} />
      <Picture id="wheel_bowl" width={size} height={size} style={StyleSheet.absoluteFill} />
      <Animated.View style={[StyleSheet.absoluteFill, rotorStyle]}>
        <Picture id="wheel_rotor" width={size} height={size} />
      </Animated.View>
      <Picture id="wheel_light" width={size} height={size} style={StyleSheet.absoluteFill} />
      <Animated.View style={[StyleSheet.absoluteFill, ballOrbitStyle]}>
        <Animated.View
          style={[
            styles.ball,
            {
              width: ballSize,
              height: ballSize,
              borderRadius: ballSize / 2,
              left: size / 2 - ballSize / 2,
              top: size / 2 - ballSize / 2,
            },
            ballStyle,
          ]}
        >
          <View
            style={[
              styles.ballShine,
              { width: ballSize * 0.38, height: ballSize * 0.38, borderRadius: ballSize, top: ballSize * 0.14, left: ballSize * 0.18 },
            ]}
          />
        </Animated.View>
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  shadow: {
    position: "absolute",
    backgroundColor: palette.black,
    shadowColor: "#000",
    shadowOpacity: 0.6,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 14,
  },
  ball: {
    position: "absolute",
    backgroundColor: palette.ivory,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(0,0,0,0.35)",
    shadowColor: "#000",
    shadowOpacity: 0.6,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 4,
  },
  ballShine: { position: "absolute", backgroundColor: "#FFFFFF" },
});
