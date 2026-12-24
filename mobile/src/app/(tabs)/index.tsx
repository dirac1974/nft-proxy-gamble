import React, { useCallback, useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "@/components/ui";
import { ScrollerContext, useScroller } from "@/components/art/moving";
import { LobbyTopBar } from "@/components/lobby/LobbyTopBar";
import { FeaturedGameBanner } from "@/components/lobby/FeaturedGameBanner";
import { GameTile } from "@/components/lobby/GameTile";
import { GAMES, type GameInfo } from "@/components/lobby/games";
import { StudioTileArt } from "@/components/lobby/StudioTileArt";
import { listSlots, type SlotSummary } from "@/services/slotGames";
import { useCompliance } from "@/components/demo/ComplianceSheet";
import { useLayout, useTabBarPad } from "@/components/layout/useLayout";
import { useWalletStore } from "@/stores/walletStore";
import { useGameStore } from "@/stores/gameStore";
import { useUiStore } from "@/stores/uiStore";
import { balanceApi } from "@/services/api";
import { BRAND, DEMO_NOTICE } from "@/config/brand";
import { palette, radius, spacing } from "@/theme";

const FEATURED = GAMES.find((g) => g.id === "slot")!;
const SECTIONS = [
  { id: "machines", title: "Machines" },
  { id: "tables", title: "Table games" },
] as const;

/** A slot folder on the server, as a lobby tile. */
const slotTile = (s: SlotSummary): GameInfo => ({
  id: `studio-${s.id}`,
  title: s.title,
  description: `${s.lines} lines${s.features.length ? ` with ${s.features.map((f) => ({ free: "free games", hold: "lock and respin", tide: "a rising tide of coins" })[f]).join(" and ")}` : ""}.`,
  route: { pathname: "/games/studio/[id]", params: { id: s.id } },
  section: "machines",
  rtp: `Pays back ${(s.rtp * 100).toFixed(1)}%`,
  betRange: `Bet ${s.minBet}–${s.maxBet} coins`,
  isNew: true,
});

export default function LobbyScreen() {
  const isAuthenticated = useWalletStore((s) => s.isAuthenticated);
  const coinBalance = useGameStore((s) => s.coinBalance);
  const setBalance = useGameStore((s) => s.setBalance);
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);
  const openCompliance = useUiStore((s) => s.openCompliance);
  const tabPad = useTabBarPad();
  const { scroller, moved } = useScroller(tabPad);
  const { isDesktop, contentWidth } = useLayout();
  const columns = contentWidth >= 1040 ? 3 : contentWidth >= 640 ? 2 : 1;
  const compliance = useCompliance().data;
  const blocked = isAuthenticated && !!compliance && !(compliance.age && compliance.regionLicensed);

  const { data: balanceData, refetch: refetchBalance } = useQuery({
    queryKey: ["balance"],
    queryFn: balanceApi.get,
    enabled: isAuthenticated,
    refetchInterval: 15_000,
  });

  // The built-in games must show even when this list cannot be read.
  const { data: slots = [] } = useQuery({ queryKey: ["slot-games"], queryFn: listSlots, staleTime: 60_000 });

  useEffect(() => {
    if (typeof balanceData === "number") setBalance(balanceData);
  }, [balanceData, setBalance]);

  // Refresh the balance whenever this tab comes into view.
  useFocusEffect(
    useCallback(() => {
      if (isAuthenticated) void refetchBalance();
    }, [isAuthenticated, refetchBalance]),
  );

  const openGame = useCallback(
    (game: GameInfo) => {
      if (!isAuthenticated) return openConnect();
      if (blocked) return openCompliance();
      router.push(game.route);
    },
    [isAuthenticated, blocked, openConnect, openCompliance],
  );

  return (
    <View style={styles.root}>
      {!isDesktop && (
        <SafeAreaView edges={["top"]} style={styles.top}>
          <LobbyTopBar isAuthenticated={isAuthenticated} balance={coinBalance} onAddCoins={openBuy} onConnect={openConnect} />
        </SafeAreaView>
      )}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, isDesktop && styles.contentDesktop, { paddingBottom: tabPad + spacing.lg }]}
        showsVerticalScrollIndicator={false}
        onScroll={moved}
        onContentSizeChange={moved}
        scrollEventThrottle={200}
        testID="lobby-scroll"
      >
        <ScrollerContext.Provider value={scroller}>
        <View style={styles.headline}>
          {isDesktop && (
            <AppText variant="title" accessibilityRole="header">
              Lobby
            </AppText>
          )}
          <AppText variant="bodySmall">{BRAND.tagline}</AppText>
          <AppText variant="caption" testID="lobby-notice">
            {DEMO_NOTICE}
          </AppText>
        </View>

        {blocked && (
          <Pressable onPress={openCompliance} style={styles.gate} accessibilityRole="button" testID="lobby-compliance">
            <Ionicons name="shield-outline" size={22} color={palette.gold} />
            <View style={styles.flex}>
              <AppText variant="bodyStrong">Complete the simulated licence checks</AppText>
              <AppText variant="bodySmall">Age and a licensed region are needed before you can buy or play.</AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={palette.gold} />
          </Pressable>
        )}

        <FeaturedGameBanner game={FEATURED} onPress={() => openGame(FEATURED)} />

        {SECTIONS.map(({ id, title }) => (
          <View key={id} style={styles.section}>
            <AppText variant="overline" style={styles.sectionTitle} accessibilityRole="header">
              {title}
            </AppText>
            <View style={styles.grid}>
              {GAMES.filter((g) => g.section === id && g.id !== FEATURED.id).map((game) => (
                <View key={game.id} style={columns === 1 ? styles.cellFull : { width: columns === 2 ? "49.3%" : "32.4%" }}>
                  <GameTile game={game} tall={columns > 1} onPress={() => openGame(game)} />
                </View>
              ))}
              {(id === "machines" ? slots : []).map((s) => (
                <View key={s.id} style={columns === 1 ? styles.cellFull : { width: columns === 2 ? "49.3%" : "32.4%" }}>
                  <GameTile game={slotTile(s)} tall={columns > 1} onPress={() => openGame(slotTile(s))} art={(w, h) => <StudioTileArt slot={s} width={w} height={h} />} />
                </View>
              ))}
            </View>
          </View>
        ))}

        {!isAuthenticated && (
          <AppText variant="caption" align="center">
            Browse freely. Connect a wallet when you're ready to play.
          </AppText>
        )}
        </ScrollerContext.Provider>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  top: { backgroundColor: palette.bg, zIndex: 2 },
  flex: { flex: 1 },
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.md, gap: spacing.lg, width: "100%", maxWidth: 1240, alignSelf: "center" },
  contentDesktop: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  headline: { gap: spacing.xs },
  gate: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s12,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.5)",
    backgroundColor: "rgba(233,196,106,0.08)",
  },
  section: { gap: spacing.s12 },
  sectionTitle: { marginLeft: spacing.xs },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: "1.4%", rowGap: spacing.s12 },
  cellFull: { width: "100%" },
});
