import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { AppText, Button } from "@/components/ui";
import { palette, radius, shadows, spacing } from "@/theme";
import { GameArt } from "./GameArt";
import type { GameId, GameInfo } from "./games";

const HEIGHT = 232;

interface FeaturedGameBannerProps {
  game: GameInfo;
  onPress: () => void;
}

export function FeaturedGameBanner({ game, onPress }: FeaturedGameBannerProps) {
  const [width, setWidth] = useState(0);
  // The painting is square: on a wide banner it keeps to the right and fades into the dark.
  const art = Math.min(width, Math.max(HEIGHT * 1.7, width * 0.62));
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Featured: ${game.title}. ${game.description}`}
      testID={`featured-${game.id}`}
      style={styles.shadow}
    >
      <View style={styles.banner} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <View style={[styles.art, { width: art, right: width < 560 ? -art * 0.24 : 0 }]}>
            <GameArt game={game.id as GameId} width={art} height={HEIGHT} count={12} />
            <LinearGradient colors={[NIGHT, "rgba(12,13,34,0)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.fade} />
          </View>
        ) : null}
        <LinearGradient colors={["rgba(12,13,34,0.94)", "rgba(12,13,34,0.72)", "rgba(12,13,34,0)"]} start={{ x: 0, y: 0 }} end={{ x: 0.8, y: 0 }} style={StyleSheet.absoluteFill} pointerEvents="none" />
        <View style={styles.copy}>
          <AppText variant="overline" tone="gold">
            Featured
          </AppText>
          <AppText variant="title" style={styles.title}>
            {game.title}
          </AppText>
          <AppText variant="bodySmall" style={styles.desc}>
            {game.description}
          </AppText>
          <Button label="Play now" size="sm" onPress={onPress} style={styles.cta} />
        </View>
      </View>
    </Pressable>
  );
}

const NIGHT = "#0C0D22";
const styles = StyleSheet.create({
  shadow: { ...shadows.e2, borderRadius: radius.xl },
  banner: {
    justifyContent: "center",
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.45)",
    overflow: "hidden",
    height: HEIGHT,
    backgroundColor: NIGHT,
  },
  art: { position: "absolute", top: 0, height: HEIGHT },
  fade: { position: "absolute", left: 0, top: 0, bottom: 0, width: "38%" },
  copy: { maxWidth: 420, width: "62%", gap: spacing.xs, paddingLeft: spacing.lg },
  title: { color: palette.text, textShadowColor: "rgba(0,0,0,0.8)", textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  desc: { color: "rgba(245,241,232,0.86)" },
  cta: { alignSelf: "flex-start", marginTop: spacing.sm },
});
