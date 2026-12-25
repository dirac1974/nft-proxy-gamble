import React, { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  Easing,
} from "react-native-reanimated";
import Svg, { G, Path } from "react-native-svg";
import { fonts, motion, palette, shadows } from "@/theme";
import { decodeCard } from "@/services/cards";
import { Picture } from "@/components/art/Picture";
import type { PictureId } from "@/components/art/pictures";
import { AppText } from "./AppText";

/** Every painted card, for `usePictures`. */
export const CARD_PICTURES: readonly PictureId[] = [
  "card_ace",
  "card_back",
  ...(["j", "q", "k"] as const).flatMap((r) => (["spades", "hearts", "diamonds", "clubs"] as const).map((s) => `court_${r}_${s}` as const)),
];

type SuitName = "clubs" | "diamonds" | "hearts" | "spades";

// Vector suits centred on (0,0) in a ~26×34 box.
export const SUIT_PATHS: Record<SuitName, string> = {
  hearts:
    "M0,7 C0,2 -4,-1 -7,-1 C-11,-1 -13,2 -13,5 C-13,10 -7,14 0,19 C7,14 13,10 13,5 C13,2 11,-1 7,-1 C4,-1 0,2 0,7 Z",
  diamonds: "M0,-12 L11,3 L0,18 L-11,3 Z",
  spades:
    "M0,-13 C0,-6 13,-1 13,8 C13,13 9,16 5,16 C3,16 1.5,15 0.5,13.5 C1.5,17 2.5,19 5,21 L-5,21 C-2.5,19 -1.5,17 -0.5,13.5 C-1.5,15 -3,16 -5,16 C-9,16 -13,13 -13,8 C-13,-1 0,-6 0,-13 Z",
  clubs:
    "M0,-13 C4,-13 7,-10 7,-6 C7,-4.5 6.4,-3.2 5.4,-2.2 C8,-3.6 11.5,-2.6 13,0.4 C14.5,3.4 13.2,7 10,8.4 C7.6,9.4 5,8.8 3.2,7 C3.4,11 4.4,14 6,16 L-6,16 C-4.4,14 -3.4,11 -3.2,7 C-5,8.8 -7.6,9.4 -10,8.4 C-13.2,7 -14.5,3.4 -13,0.4 C-11.5,-2.6 -8,-3.6 -5.4,-2.2 C-6.4,-3.2 -7,-4.5 -7,-6 C-7,-10 -4,-13 0,-13 Z",
};

// How far each suit's middle sits below its (0,0), so that a turned pip lands in the same place.
const SUIT_MIDDLE: Record<SuitName, number> = { hearts: 9, diamonds: 3, spades: 4, clubs: 1.5 };

// Pip places on a 100×140 card: [x, y], those below the middle turned over.
const L = 35, C = 50, R = 65;
const rowsOf = (xs: readonly number[], ys: readonly number[]) => ys.flatMap((y) => xs.map((x) => [x, y] as const));
const PIPS: Record<number, readonly (readonly [number, number])[]> = {
  2: rowsOf([C], [30, 110]),
  3: rowsOf([C], [30, 70, 110]),
  4: rowsOf([L, R], [30, 110]),
  5: [...rowsOf([L, R], [30, 110]), [C, 70]],
  6: rowsOf([L, R], [30, 70, 110]),
  7: [...rowsOf([L, R], [30, 70, 110]), [C, 50]],
  8: [...rowsOf([L, R], [30, 70, 110]), [C, 50], [C, 90]],
  9: [...rowsOf([L, R], [30, 56.7, 83.3, 110]), [C, 70]],
  10: [...rowsOf([L, R], [30, 56.7, 83.3, 110]), [C, 43.4], [C, 96.6]],
};

export const CARD_RATIO = 1.4;

function SuitGlyph({ suit, size, color }: { suit: SuitName; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="-15 -15 30 38">
      <Path d={SUIT_PATHS[suit]} fill={color} />
    </Svg>
  );
}

function Corner({ rank, suit, ink, width, flip }: { rank: string; suit: SuitName; ink: string; width: number; flip?: boolean }) {
  const size = width * 0.21;
  const place = { top: width * 0.045, left: width * 0.03 };
  return (
    <View style={[styles.corner, { width: width * 0.23 }, flip ? [styles.cornerFlip, { bottom: place.top, right: place.left }] : place]}>
      <AppText style={[styles.cornerRank, { color: ink, fontSize: size, lineHeight: size * 1.05 }, rank === "10" && { letterSpacing: -size * 0.09 }]}>{rank}</AppText>
      <SuitGlyph suit={suit} size={width * 0.15} color={ink} />
    </View>
  );
}

const STAR = "M0,-15 L3.8,-5 L14.3,-4.6 L6.1,2 L8.9,12.1 L0,6.3 L-8.9,12.1 L-6.1,2 L-14.3,-4.6 L-3.8,-5 Z";
/** Joker: a cap and bells over a star, one red and one black. */
function JokerFront({ cardIndex, width }: { cardIndex: number; width: number }) {
  const ink = cardIndex === 52 ? palette.ruby : palette.ink;
  const word = (
    <View style={[styles.corner, { top: width * 0.06, left: width * 0.05, width: width * 0.17 }]}>
      {[..."JOKER"].map((c, i) => (
        <AppText key={i} style={[styles.cornerRank, { color: ink, fontSize: width * 0.15, lineHeight: width * 0.165 }]}>{c}</AppText>
      ))}
    </View>
  );
  const small = width < 52;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Svg width={width} height={width * CARD_RATIO} viewBox="0 0 100 140" style={StyleSheet.absoluteFill}>
        <G transform={small ? "translate(50 74) scale(1.35)" : "translate(56 72)"}>
          <Path d="M-24,14 C-34,-4 -30,-26 -14,-28 C-6,-27 -2,-20 0,-10 C2,-20 6,-27 14,-28 C30,-26 34,-4 24,14 Z" fill={ink} />
          <Path d="M0,14 C-10,0 -8,-26 0,-38 C8,-26 10,0 0,14 Z" fill={palette.gold} />
          <Path d="M-25,14 L25,14 L22,24 L-22,24 Z" fill={palette.goldDeep} />
          {[[-14, -31], [0, -41], [14, -31]].map(([x, y]) => <Path key={x} d={`M${x! - 4},${y} a4,4 0 1,0 8,0 a4,4 0 1,0 -8,0`} fill={palette.goldLight} stroke={palette.goldDeep} strokeWidth={1} />)}
          <G transform="translate(0 44) scale(0.8)"><Path d={STAR} fill={palette.gold} stroke={palette.goldDeep} strokeWidth={1.2} /></G>
        </G>
      </Svg>
      {small ? null : word}
    </View>
  );
}

function CardFront({ cardIndex, width }: { cardIndex: number; width: number }) {
  return cardIndex >= 52 ? <JokerFront cardIndex={cardIndex} width={width} /> : <SuitFront cardIndex={cardIndex} width={width} />;
}

/** A card that never moves or answers to a tap: cheap enough to show dozens. Null shows the back. */
export const CardFace = React.memo(function CardFace({ card, width, lit = false, dim = false }: { card: number | null; width: number; lit?: boolean; dim?: boolean }) {
  return (
    <View style={[styles.card, { width, height: width * CARD_RATIO, borderRadius: width * 0.08 }, lit && styles.highlight, dim && { opacity: 0.45 }]}>
      {card === null ? <CardBack width={width} /> : <CardFront cardIndex={card} width={width} />}
    </View>
  );
});

function SuitFront({ cardIndex, width }: { cardIndex: number; width: number }) {
  const card = decodeCard(cardIndex);
  const suit = card.suitName as SuitName;
  const ink = card.isRed ? palette.ruby : palette.ink;
  const height = width * CARD_RATIO;
  const n = card.rank === "T" ? 10 : Number(card.rank);
  const rank = card.rank === "T" ? "10" : card.rank;

  // Small cards get a bigger index and a single suit, for legibility.
  if (width < 52) {
    return (
      <View style={StyleSheet.absoluteFill}>
        <View style={[styles.corner, { top: width * 0.05, left: width * 0.06 }]}>
          <AppText style={[styles.cornerRank, { color: ink, fontSize: width * 0.3, lineHeight: width * 0.315 }]}>{rank}</AppText>
          <SuitGlyph suit={suit} size={width * 0.22} color={ink} />
        </View>
        <View style={[styles.corner, { bottom: width * 0.08, right: width * 0.08 }]}>
          <SuitGlyph suit={suit} size={width * 0.46} color={ink} />
        </View>
      </View>
    );
  }
  return (
    <View style={StyleSheet.absoluteFill}>
      {n >= 2 && n <= 10 ? (
        <Svg width={width} height={height} viewBox="0 0 100 140" style={StyleSheet.absoluteFill}>
          {PIPS[n]!.map(([x, y]) => (
            <G key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${y > 70 ? -0.56 : 0.56}) translate(0 ${-SUIT_MIDDLE[suit]})`}>
              <Path d={SUIT_PATHS[suit]} fill={ink} />
            </G>
          ))}
        </Svg>
      ) : (
        <View style={styles.centerFill}>
          {card.rank === "A" ? (
            suit === "spades" ? (
              <Picture id="card_ace" width={width * 0.62} height={width * 0.62} />
            ) : (
              <SuitGlyph suit={suit} size={width * 0.5} color={ink} />
            )
          ) : (
            <Picture id={`court_${card.rank.toLowerCase()}_${suit}` as PictureId} width={width * 0.56} height={width * 1.12} />
          )}
        </View>
      )}
      <Corner rank={rank} suit={suit} ink={ink} width={width} />
      <Corner rank={rank} suit={suit} ink={ink} width={width} flip />
    </View>
  );
}

function CardBack({ width }: { width: number }) {
  const edge = width * 0.045;
  return (
    <View style={[StyleSheet.absoluteFill, { padding: edge, backgroundColor: palette.ivory }]}>
      <Picture id="card_back" width={width - edge * 2} height={width * CARD_RATIO - edge * 2} style={{ borderRadius: width * 0.05 }} />
    </View>
  );
}

export interface PlayingCardProps {
  cardIndex?: number | null;
  faceDown?: boolean;
  held?: boolean;
  dimmed?: boolean;
  highlighted?: boolean;
  width?: number;
  onPress?: () => void;
  disabled?: boolean;
  /** Stagger index for the deal-in animation (fires on mount). */
  dealIndex?: number;
  /** Delay before a face change flips over (ms). */
  flipDelay?: number;
  testID?: string;
  accessibilityLabel?: string;
  showHeldTab?: boolean;
}

export function PlayingCard({
  cardIndex,
  faceDown = false,
  held = false,
  dimmed = false,
  highlighted = false,
  width = 62,
  onPress,
  disabled = false,
  dealIndex,
  flipDelay = 0,
  testID,
  accessibilityLabel,
  showHeldTab = true,
}: PlayingCardProps) {
  const height = width * CARD_RATIO;
  const showBack = faceDown || cardIndex === null || cardIndex === undefined;
  const [shown, setShown] = useState<{ back: boolean; index: number | null | undefined }>({
    back: showBack,
    index: cardIndex,
  });

  const flipX = useSharedValue(1);
  const lift = useSharedValue(held ? 1 : 0);
  const enter = useSharedValue(dealIndex !== undefined ? 0 : 1);
  const dim = useSharedValue(dimmed ? 1 : 0);
  const first = useRef(true);

  useEffect(() => {
    if (dealIndex === undefined) return;
    enter.value = withDelay(
      dealIndex * motion.dealStagger,
      withTiming(1, { duration: motion.dealTravel, easing: Easing.out(Easing.cubic) }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Flip when the face changes: squash to 0, swap, expand.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (shown.back === showBack && shown.index === cardIndex) return;
    const half = motion.flip / 2;
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(
      setTimeout(() => {
        flipX.value = withTiming(0, { duration: half, easing: Easing.in(Easing.quad) });
        timers.push(
          setTimeout(() => {
            setShown({ back: showBack, index: cardIndex });
            flipX.value = withTiming(1, { duration: half, easing: Easing.out(Easing.quad) });
          }, half),
        );
      }, flipDelay),
    );
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showBack, cardIndex]);

  useEffect(() => {
    lift.value = withSpring(held ? 1 : 0, motion.springSnappy);
  }, [held, lift]);

  useEffect(() => {
    dim.value = withTiming(dimmed ? 1 : 0, { duration: motion.slow });
  }, [dimmed, dim]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: enter.value * interpolate(dim.value, [0, 1], [1, 0.45]),
    transform: [
      { translateY: interpolate(enter.value, [0, 1], [-60, 0]) + interpolate(lift.value, [0, 1], [0, -8]) },
      { translateX: interpolate(enter.value, [0, 1], [40, 0]) },
      { scaleX: flipX.value },
      { scale: interpolate(lift.value, [0, 1], [1, 1.04]) },
    ],
  }));

  const tabStyle = useAnimatedStyle(() => ({
    opacity: lift.value,
    transform: [{ translateY: interpolate(lift.value, [0, 1], [6, 0]) }],
  }));

  const card = cardIndex !== null && cardIndex !== undefined ? decodeCard(cardIndex) : null;
  const label =
    accessibilityLabel ??
    (showBack || !card ? "Face-down card" : `${card.label}${held ? ", held" : ""}`);

  const body = (
    <Animated.View
      style={[
        styles.card,
        { width, height, borderRadius: width * 0.08 },
        shadows.card,
        held && styles.heldBorder,
        highlighted && styles.highlight,
        cardStyle,
      ]}
    >
      {shown.back || shown.index === null || shown.index === undefined ? (
        <CardBack width={width} />
      ) : (
        <CardFront cardIndex={shown.index} width={width} />
      )}
    </Animated.View>
  );

  const tab = showHeldTab ? (
    <Animated.View style={[styles.heldTab, tabStyle]} pointerEvents="none">
      <AppText style={styles.heldText}>HELD</AppText>
    </Animated.View>
  ) : null;

  if (!onPress) {
    return (
      <View style={styles.slot} testID={testID} accessible accessibilityLabel={label}>
        {held && tab}
        {body}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      style={styles.slot}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={disabled ? undefined : held ? "Double tap to release" : "Double tap to hold"}
      accessibilityState={{ selected: held, disabled }}
    >
      {held && tab}
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  slot: { alignItems: "center" },
  card: {
    backgroundColor: palette.ivory,
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.14)",
    overflow: "hidden",
  },
  heldBorder: { borderWidth: 2, borderColor: palette.gold, ...shadows.goldGlow },
  highlight: { borderWidth: 2, borderColor: palette.gold },
  corner: { position: "absolute", alignItems: "center", zIndex: 2 },
  cornerFlip: { transform: [{ rotate: "180deg" }] },
  cornerRank: { fontFamily: fonts.heavy, includeFontPadding: false, letterSpacing: -0.5 },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  heldTab: {
    position: "absolute",
    top: -22,
    zIndex: 5,
    backgroundColor: palette.gold,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
    ...shadows.goldGlow,
  },
  heldText: { fontFamily: fonts.heavy, fontSize: 10, letterSpacing: 1.5, color: palette.goldInk },
});
