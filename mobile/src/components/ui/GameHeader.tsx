import React from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { fonts, palette, spacing } from "@/theme";
import { AppText } from "./AppText";
import { BalancePill } from "./BalancePill";
import { haptic } from "./haptics";

interface GameHeaderProps {
  title: string;
  subtitle?: string;
  balance: number;
  onAddCoins?: () => void;
  onInfo?: () => void;
  onBack?: () => void;
  right?: React.ReactNode;
}

// Top bar for game screens: back · title · balance · rules.
export function GameHeader({ title, subtitle, balance, onAddCoins, onInfo, onBack, right }: GameHeaderProps) {
  // Web ignores adjustsFontSizeToFit, so narrow phones get a smaller title up front.
  const narrow = useWindowDimensions().width < 420;
  return (
    <View style={styles.bar}>
      <Pressable
        onPress={() => {
          haptic("light");
          if (onBack) onBack();
          else if (router.canGoBack()) router.back();
          else router.replace("/");
        }}
        style={styles.iconBtn}
        accessibilityRole="button"
        accessibilityLabel="Back to lobby"
        hitSlop={8}
        testID="game-back"
      >
        <Ionicons name="chevron-back" size={22} color={palette.text} />
      </Pressable>
      <View style={styles.titleWrap}>
        <AppText
          style={[styles.title, narrow && styles.titleNarrow]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          testID="game-title"
        >
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
      <BalancePill amount={balance} onAdd={onAddCoins} compact />
      {onInfo && (
        <Pressable
          onPress={() => {
            haptic("light");
            onInfo();
          }}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Rules and payouts"
          hitSlop={8}
          testID="game-info"
        >
          <Ionicons name="information-circle-outline" size={22} color={palette.gold} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.s12,
    paddingVertical: spacing.sm,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  titleWrap: { flex: 1, minWidth: 0 },
  title: { fontFamily: fonts.display, fontSize: 18, color: palette.text, letterSpacing: 0.5 },
  titleNarrow: { fontSize: 14.5, letterSpacing: 0 },
  subtitle: { color: palette.goldLight, opacity: 0.8, fontSize: 10, lineHeight: 13 },
});
