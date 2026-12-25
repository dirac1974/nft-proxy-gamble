import React, { useEffect } from "react";
import { View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

interface FrameStripProps {
  /** Frames side by side in one picture. */
  frames: number;
  /** One run through them all. */
  ms: number;
  width: number;
  height: number;
  /** Where to start, 0 to 1, so that neighbours do not move in step. */
  from?: number;
  /** A new value starts it again from the first frame. */
  run?: number;
  children: React.ReactNode;
}

/** Plays a picture strip by sliding it one frame at a time behind a window. */
export function FrameStrip({ frames, ms, width, height, from = 0, run, children }: FrameStripProps) {
  const t = useSharedValue(from * frames);
  useEffect(() => {
    const first = from * frames;
    t.value = first;
    t.value = withRepeat(withTiming(first + frames, { duration: ms, easing: Easing.linear }), -1);
  }, [t, frames, ms, from, run]);
  const step = useAnimatedStyle(() => ({ transform: [{ translateX: -(Math.floor(t.value) % frames) * width }] }));
  return (
    <View style={{ width, height, overflow: "hidden" }}>
      <Animated.View style={[{ width: width * frames, height }, step]}>{children}</Animated.View>
    </View>
  );
}
