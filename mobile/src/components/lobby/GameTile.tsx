import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { AppText, Badge, haptic } from "@/components/ui";
import { gradients, motion, palette, radius, shadows, spacing } from "@/theme";
import { GameArt } from "./GameArt";
import type { GameId, GameInfo } from "./games";

const ART = 112;
// Art is drawn inset inside the panel so rounded/edge-hugging tile art is never clipped by the tile corners.
const ART_INSET = 10;
const ART_SIZE = ART - ART_INSET * 2;

interface GameTileProps {
  game: GameInfo;
  onPress: () => void;
  /** Drawn in place of the built-in art. */
  art?: (size: number) => React.ReactNode;
}

export function GameTile({ game, onPress, art }: GameTileProps) {
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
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
        style={styles.tile}
      >
        <LinearGradient colors={gradients.felt} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.art}>
          <View style={styles.artBox}>
            {art ? art(ART_SIZE) : <GameArt game={game.id as GameId} size={ART_SIZE} />}
          </View>
        </LinearGradient>
        <View style={styles.info}>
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
        <Ionicons name="chevron-forward" size={18} color={palette.textFaint} style={styles.chevron} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, ...shadows.e1 }, // tiles in a row share the tallest one's height
  tile: {
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.hairline,
    overflow: "hidden",
    minHeight: ART,
  },
  art: { width: ART, alignSelf: "stretch", alignItems: "center", justifyContent: "center", overflow: "hidden" },
  artBox: { width: ART_SIZE, height: ART_SIZE, alignItems: "center", justifyContent: "center" },
  info: { flex: 1, paddingVertical: spacing.s12, paddingLeft: spacing.md, gap: spacing.xs },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xs },
  chevron: { marginHorizontal: spacing.s12 },
});
