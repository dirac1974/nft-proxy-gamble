import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { AppText, Badge, haptic } from "@/components/ui";
import { motion, palette, radius, shadows, spacing } from "@/theme";
import { GameArt } from "./GameArt";
import type { GameId, GameInfo } from "./games";

const SIDE_ART = 128;

interface GameTileProps {
  game: GameInfo;
  onPress: () => void;
  /** Picture above the text, for tiles in columns. Beside it otherwise. */
  tall?: boolean;
  /** Drawn in place of the built-in art. */
  art?: (width: number, height: number) => React.ReactNode;
}

export function GameTile({ game, onPress, tall = false, art }: GameTileProps) {
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const [box, setBox] = useState({ width: 0, height: 0 });
  return (
    <Animated.View style={[styles.wrap, anim]}>
      <Pressable
        testID={`tile-${game.id}`}
        onPress={() => {
          haptic("light");
          onPress();
        }}
        onPressIn={() => {
          scale.value = withSpring(0.97, motion.springSnappy);
        }}
        onPressOut={() => {
          scale.value = withSpring(1, motion.springSnappy);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${game.title}. ${game.description} ${game.betRange}.`}
        style={[styles.tile, !tall && styles.row]}
      >
        <View
          style={tall ? styles.top : styles.side}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setBox((b) => (b.width === width && b.height === height ? b : { width, height }));
          }}
        >
          <View style={StyleSheet.absoluteFill}>
            {box.width > 0 ? art ? art(box.width, box.height) : <GameArt game={game.id as GameId} {...box} /> : null}
          </View>
          <LinearGradient
            colors={["rgba(21,27,44,0)", palette.surface]}
            start={tall ? { x: 0, y: 0 } : { x: 0, y: 0 }}
            end={tall ? { x: 0, y: 1 } : { x: 1, y: 0 }}
            style={tall ? styles.fadeDown : styles.fadeSide}
            pointerEvents="none"
          />
        </View>
        <View style={[styles.info, tall && styles.infoTall]}>
          <AppText variant="heading3">{game.title}</AppText>
          <AppText variant="bodySmall" numberOfLines={2}>
            {game.description}
          </AppText>
          <View style={styles.badges}>
            {game.isNew ? <Badge label="New" tone="success" /> : null}
            <Badge label={game.rtp} tone="gold" />
            <Badge label={game.betRange} />
          </View>
        </View>
        {tall ? null : <Ionicons name="chevron-forward" size={18} color={palette.textFaint} style={styles.chevron} />}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, ...shadows.e1 }, // tiles in a row share the tallest one's height
  tile: {
    flexGrow: 1,
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.hairlineStrong,
    overflow: "hidden",
  },
  row: { flexDirection: "row", alignItems: "center", minHeight: SIDE_ART },
  top: { width: "100%", aspectRatio: 1.9, overflow: "hidden" },
  side: { width: SIDE_ART, alignSelf: "stretch", overflow: "hidden" },
  fadeDown: { position: "absolute", left: 0, right: 0, bottom: -1, height: "32%" },
  fadeSide: { position: "absolute", top: 0, bottom: 0, right: -1, width: "28%" },
  info: { flex: 1, paddingVertical: spacing.s12, paddingLeft: spacing.s12, gap: spacing.xs },
  infoTall: { flexGrow: 1, flexShrink: 0, flexBasis: "auto", paddingLeft: spacing.md, paddingRight: spacing.md, paddingTop: spacing.xs, paddingBottom: spacing.md },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xs },
  chevron: { marginHorizontal: spacing.s12 },
});
