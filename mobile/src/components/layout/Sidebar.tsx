import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import { AppText, BalancePill, Button } from "@/components/ui";
import { useGameStore } from "@/stores/gameStore";
import { useUiStore } from "@/stores/uiStore";
import { useWalletStore } from "@/stores/walletStore";
import { BRAND, DEMO_NOTICE } from "@/config/brand";
import { fonts, palette, radius, spacing } from "@/theme";
import { SIDEBAR_WIDTH } from "./useLayout";

const ICONS: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  index: ["diamond", "diamond-outline"],
  wallet: ["wallet", "wallet-outline"],
  profile: ["person-circle", "person-circle-outline"],
};

/** Desktop navigation: replaces the bottom tab bar. */
export function Sidebar({ state, descriptors, navigation }: BottomTabBarProps) {
  const isAuthenticated = useWalletStore((s) => s.isAuthenticated);
  const balance = useGameStore((s) => s.coinBalance);
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);

  return (
    <View style={styles.bar} testID="sidebar">
      <View style={styles.brand} accessible accessibilityRole="header" accessibilityLabel={BRAND.name}>
        <AppText style={styles.wordmark}>{BRAND.wordmark}</AppText>
        <AppText style={styles.sub}>{BRAND.sub}</AppText>
      </View>
      <View style={styles.nav} accessibilityRole="tablist">
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const title = descriptors[route.key]!.options.title ?? route.name;
          const [on, off] = ICONS[route.name] ?? ICONS.index!;
          return (
            <Pressable
              key={route.key}
              onPress={() => {
                const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={title}
              testID={`tab-${route.name === "index" ? "lobby" : route.name}`}
              style={(s) => [styles.item, focused && styles.itemActive, (s as { hovered?: boolean }).hovered && styles.itemHover]}
            >
              <Ionicons name={focused ? on : off} size={20} color={focused ? palette.gold : palette.textDim} />
              <AppText variant="bodyStrong" style={{ color: focused ? palette.gold : palette.textDim }}>
                {title}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.foot}>
        {isAuthenticated ? (
          <>
            <AppText variant="overline">Balance</AppText>
            <BalancePill amount={balance} onAdd={openBuy} />
          </>
        ) : (
          <Button label="Connect wallet" size="sm" icon="wallet-outline" onPress={openConnect} testID="topbar-connect" />
        )}
        <AppText variant="caption">{DEMO_NOTICE}</AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    width: SIDEBAR_WIDTH,
    backgroundColor: palette.bgRaised,
    borderRightWidth: 1,
    borderRightColor: "rgba(233,196,106,0.18)",
    padding: spacing.md,
    gap: spacing.lg,
  },
  brand: { paddingHorizontal: spacing.sm, paddingTop: spacing.sm },
  wordmark: { fontFamily: fonts.displayBlack, fontSize: 28, lineHeight: 34, letterSpacing: 5, color: palette.gold },
  sub: { fontFamily: fonts.bold, fontSize: 10, letterSpacing: 6, color: palette.textDim, marginLeft: 2 },
  nav: { gap: spacing.xs },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.s12, paddingHorizontal: spacing.s12, height: 44, borderRadius: radius.md },
  itemActive: { backgroundColor: "rgba(233,196,106,0.12)" },
  itemHover: { backgroundColor: palette.surfaceHi },
  foot: { marginTop: "auto", gap: spacing.s12, alignItems: "flex-start" },
});
