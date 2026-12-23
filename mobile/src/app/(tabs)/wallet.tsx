import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppText, Button, EmptyState } from "@/components/ui";
import { BalanceHero, MIN_CASHOUT_COINS } from "@/components/wallet/BalanceHero";
import { VoucherCard } from "@/components/wallet/VoucherCard";
import { useLayout, useTabBarPad } from "@/components/layout/useLayout";
import { formatCoins, formatCredits } from "@/config/brand";
import { useWalletStore } from "@/stores/walletStore";
import { useGameStore } from "@/stores/gameStore";
import { useUiStore } from "@/stores/uiStore";
import { balanceApi, nftApi, type Voucher } from "@/services/api";
import { fonts, palette, radius, spacing } from "@/theme";

/** A voucher received from another wallet can be opened by its number. */
function VoucherLookup() {
  const [value, setValue] = useState("");
  const id = value.trim().replace(/^#/, "");
  const valid = /^\d{1,30}$/.test(id);
  const open = () => valid && router.push(`/voucher/${id}` as never);
  return (
    <View style={styles.lookup}>
      <AppText variant="overline">Received a voucher?</AppText>
      <View style={styles.lookupRow}>
        <TextInput
          value={value}
          onChangeText={setValue}
          onSubmitEditing={open}
          placeholder="Voucher number"
          placeholderTextColor={palette.textFaint}
          keyboardType="number-pad"
          style={styles.input}
          accessibilityLabel="Voucher number"
          testID="voucher-lookup-input"
        />
        <Button label="Open" size="sm" variant="secondary" onPress={open} disabled={!valid} testID="voucher-lookup-open" />
      </View>
    </View>
  );
}

export default function WalletScreen() {
  const isAuthenticated = useWalletStore((s) => s.isAuthenticated);
  const coinBalance = useGameStore((s) => s.coinBalance);
  const setBalance = useGameStore((s) => s.setBalance);
  const openCashOut = useUiStore((s) => s.openCashOut);
  const openBuy = useUiStore((s) => s.openBuy);
  const openConnect = useUiStore((s) => s.openConnect);
  const tabPad = useTabBarPad();
  const { isDesktop, contentWidth } = useLayout();
  const qc = useQueryClient();
  const columns = contentWidth >= 1100 ? 2 : contentWidth >= 700 && !isDesktop ? 2 : 1;

  const { data: balanceData, refetch: refetchBalance } = useQuery({
    queryKey: ["balance"],
    queryFn: balanceApi.get,
    enabled: isAuthenticated,
  });

  useEffect(() => {
    if (typeof balanceData === "number") setBalance(balanceData);
  }, [balanceData, setBalance]);

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["nfts"],
    queryFn: nftApi.list,
    enabled: isAuthenticated,
    // Only poll while a voucher is still being minted.
    refetchInterval: (q) => {
      const vouchers = q.state.data ?? [];
      return vouchers.some((v) => v.mintStatus === "PENDING" || v.mintStatus === "MINTING") ? 3_000 : false;
    },
  });

  // Refresh whenever this tab comes into view.
  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated) return;
      void refetchBalance();
      void refetch();
    }, [isAuthenticated, refetchBalance, refetch]),
  );

  const onRefresh = useCallback(() => {
    void refetch();
    void qc.invalidateQueries({ queryKey: ["balance"] });
  }, [refetch, qc]);

  const header = (
    <SafeAreaView edges={["top"]} style={[styles.header, isDesktop && styles.desktopPad]}>
      <AppText variant="title" accessibilityRole="header">
        Wallet
      </AppText>
    </SafeAreaView>
  );

  if (!isAuthenticated) {
    return (
      <View style={styles.root}>
        {header}
        <View style={[styles.centred, { paddingBottom: tabPad }]}>
          <EmptyState
            icon="wallet-outline"
            title="Sign in to see your wallet"
            body="Your coins and vouchers appear here once your demo wallet is signed in."
            cta={{ label: "Demo wallet", onPress: openConnect, testID: "wallet-connect" }}
          />
        </View>
      </View>
    );
  }

  const vouchers = (data ?? []) as Voucher[];
  const canCashOut = Math.floor(coinBalance) >= MIN_CASHOUT_COINS;

  return (
    <View style={styles.root}>
      {header}
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, isDesktop && [styles.contentDesktop, styles.desktopPad], { paddingBottom: tabPad + spacing.lg }]}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={onRefresh} tintColor={palette.gold} />}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.side, isDesktop && styles.sideDesktop]}>
          <BalanceHero balance={coinBalance} onCashOut={openCashOut} onBuy={openBuy} />
          <VoucherLookup />
        </View>
        <View style={[styles.list, isDesktop && styles.flex]}>
          <AppText variant="overline" style={styles.sectionTitle} accessibilityRole="header">
            Your cash-outs
          </AppText>
          {vouchers.length === 0 ? (
            isLoading ? (
              <ActivityIndicator color={palette.gold} style={styles.loading} />
            ) : (
              <EmptyState
                icon="ticket-outline"
                title="No cash-outs yet"
                body={
                  canCashOut
                    ? "When you cash out, your coins become a voucher here with a record of your play."
                    : `When you cash out, your coins become a voucher here. Cash-outs start at ${formatCoins(MIN_CASHOUT_COINS)} coins (${formatCredits(MIN_CASHOUT_COINS)}).`
                }
                cta={canCashOut ? { label: "Cash out", onPress: openCashOut, testID: "empty-cashout" } : undefined}
                testID="vouchers-empty"
              />
            )
          ) : (
            <View style={styles.grid}>
              {vouchers.map((v) => (
                <View key={v.id} style={{ width: columns === 1 ? "100%" : "49%" }}>
                  <VoucherCard item={v} />
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.s12, width: "100%", maxWidth: 1240, alignSelf: "center" },
  desktopPad: { paddingHorizontal: spacing.xl },
  centred: { flex: 1, justifyContent: "center" },
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, gap: spacing.lg, width: "100%", maxWidth: 1240, alignSelf: "center" },
  contentDesktop: { flexDirection: "row", alignItems: "flex-start" },
  side: { gap: spacing.md, width: "100%", maxWidth: 560, alignSelf: "center" },
  sideDesktop: { width: 360, alignSelf: "flex-start" },
  list: { gap: spacing.s12 },
  sectionTitle: { marginLeft: spacing.xs },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: spacing.s12 },
  loading: { marginTop: spacing.xl },
  lookup: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.hairline },
  lookupRow: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  input: {
    flex: 1,
    minWidth: 0,
    height: 36,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.hairlineStrong,
    backgroundColor: palette.bg,
    paddingHorizontal: spacing.s12,
    color: palette.text,
    fontFamily: fonts.medium,
  },
});
