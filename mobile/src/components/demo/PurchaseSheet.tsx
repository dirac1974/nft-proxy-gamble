import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppText, CoinIcon, Sheet, haptic } from "@/components/ui";
import { RG_QUERY_KEY } from "@/components/shell/ResponsibleGamingSection";
import { PROFILE_ROUTE, formatRgTime } from "@/components/shell/RgBlockNotice";
import { demoApi, newIdempotencyKey, rgApi, type ApiError } from "@/services/api";
import { playSound } from "@/services/soundService";
import { useDemoStore } from "@/stores/demoStore";
import { useGameStore } from "@/stores/gameStore";
import { useWalletStore } from "@/stores/walletStore";
import { DEMO_NOTICE, formatCoins, formatCredits } from "@/config/brand";
import type { CoinPack } from "@/config/demo";
import { fonts, palette, radius, shadows, spacing } from "@/theme";

interface PurchaseSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Fired once per successful, server-verified purchase. */
  onPurchased?: (coins: number) => void;
}

function friendlyError(e: ApiError): string | null {
  if (e.code === "COMPLIANCE_REQUIRED" || e.code === "REGION_NOT_LICENSED") return null; // the checks sheet opens
  if (/deposit limit|break|self-exclu/i.test(e.message)) return e.message;
  return "The simulated purchase didn't go through. Please try again.";
}

function CoinStack({ count }: { count: number }) {
  return (
    <View style={[styles.stack, { width: 30 + (count - 1) * 8 }]}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.stackCoin, { left: i * 8, top: 8 - i * 2 }]}>
          <CoinIcon size={28} />
        </View>
      ))}
    </View>
  );
}

export function PurchaseSheet({ visible, onClose, onPurchased }: PurchaseSheetProps) {
  const packs = useDemoStore((s) => s.config?.packs) ?? [];
  const balance = useGameStore((s) => s.coinBalance);
  const setBalance = useGameStore((s) => s.setBalance);
  const isAuthenticated = useWalletStore((s) => s.isAuthenticated);
  const qc = useQueryClient();
  // One key per pack until it succeeds, so retrying after a network error cannot buy twice.
  const keys = useRef(new Map<string, string>());
  const [error, setError] = useState<string | null>(null);

  const rg = useQuery({ queryKey: RG_QUERY_KEY, queryFn: rgApi.get, enabled: visible && isAuthenticated });
  const depositLimit = rg.data?.limits.dailyDepositLimitCoins ?? null;
  const usedToday = rg.data?.today.depositsCoins ?? 0;
  const remaining = depositLimit === null ? Infinity : Math.max(0, depositLimit - usedToday);
  const pausedUntil = rg.data?.selfExcludedUntil ?? rg.data?.coolOffUntil ?? null;

  const buy = useMutation({
    mutationFn: (pack: CoinPack) => {
      const key = keys.current.get(pack.id) ?? newIdempotencyKey();
      keys.current.set(pack.id, key);
      return demoApi.purchase(pack.id, key);
    },
    onMutate: () => setError(null),
    onSuccess: (res, pack) => {
      keys.current.delete(pack.id);
      setBalance(res.newBalance);
      qc.setQueryData(["balance"], res.newBalance);
      void qc.invalidateQueries({ queryKey: RG_QUERY_KEY });
      haptic("success");
      void playSound("chip_collect");
      onClose();
      onPurchased?.(res.coinsGranted);
    },
    onError: (e: ApiError) => {
      haptic("error");
      setError(friendlyError(e));
    },
  });
  const busy = buy.isPending;

  return (
    <Sheet visible={visible} onClose={onClose} dismissable={!busy} title="Simulated purchase" testID="buy-sheet">
      <View style={styles.notice}>
        <Ionicons name="information-circle-outline" size={18} color={palette.gold} />
        <AppText variant="bodySmall" style={styles.flex}>
          {DEMO_NOTICE} Nothing is charged: no card, no payment provider, no app store.
        </AppText>
      </View>

      <View style={styles.balanceRow}>
        <AppText variant="bodySmall">Current balance</AppText>
        <View style={styles.balanceValue}>
          <CoinIcon size={16} />
          <AppText variant="money" style={styles.balanceText}>
            {formatCoins(balance)}
          </AppText>
        </View>
      </View>

      {depositLimit !== null && (
        <View style={styles.limitRow} testID="buy-deposit-limit">
          <Ionicons name="shield-checkmark-outline" size={16} color={palette.gold} />
          <AppText variant="bodySmall" style={styles.flex}>
            Daily deposit limit: {formatCoins(Math.min(usedToday, depositLimit))} of {formatCoins(depositLimit)} used
          </AppText>
          <Pressable
            onPress={() => {
              onClose();
              router.push(PROFILE_ROUTE);
            }}
            accessibilityRole="link"
            hitSlop={8}
            testID="buy-set-limits"
          >
            <AppText variant="bodySmall" tone="gold">
              Set limits
            </AppText>
          </Pressable>
        </View>
      )}
      {pausedUntil && (
        <View style={styles.status} accessibilityRole="alert" testID="buy-rg-paused">
          <Ionicons name="cafe-outline" size={18} color={palette.gold} />
          <AppText variant="bodySmall" style={styles.flex}>
            {rg.data?.selfExcludedUntil ? "You've self-excluded" : `You're taking a break until ${formatRgTime(pausedUntil)}`}, so
            coin purchases are paused. You can still cash out anytime.
          </AppText>
        </View>
      )}

      {error && (
        <View style={[styles.status, styles.statusError]} accessibilityRole="alert">
          <Ionicons name="alert-circle" size={18} color={palette.danger} />
          <AppText variant="bodySmall" style={styles.flex}>
            {error}
          </AppText>
        </View>
      )}

      <View style={styles.grid}>
        {packs.map((pack, i) => {
          const pending = busy && buy.variables?.id === pack.id;
          const overLimit = pack.coins > remaining;
          const disabled = busy || overLimit || !!pausedUntil;
          return (
            <Pressable
              key={pack.id}
              testID={`coin-pack-${pack.coins}`}
              onPress={() => buy.mutate(pack)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`Simulated purchase of ${pack.coins} coins`}
              accessibilityState={{ busy: pending, disabled }}
              style={({ pressed }) => [styles.pack, disabled && !pending && styles.dimmed, pressed && styles.pressed]}
            >
              <CoinStack count={Math.min(i + 1, 4)} />
              <View style={styles.flex}>
                <View style={styles.amountRow}>
                  <AppText variant="money" style={styles.packCoins}>
                    {formatCoins(pack.coins)}
                  </AppText>
                  <AppText variant="bodySmall">coins</AppText>
                </View>
                {overLimit && !pausedUntil ? (
                  <AppText variant="caption" testID={`coin-pack-note-${pack.coins}`}>
                    {remaining > 0 ? `Over today's limit: ${formatCoins(remaining)} coins left` : "Today's deposit limit reached"}
                  </AppText>
                ) : (
                  <AppText variant="caption">Priced at par</AppText>
                )}
              </View>
              {pending ? (
                <ActivityIndicator color={palette.gold} />
              ) : (
                <AppText variant="bodyStrong" style={styles.price}>
                  {formatCredits(pack.coins)}
                </AppText>
              )}
            </Pressable>
          );
        })}
      </View>

      <AppText variant="caption" align="center">
        DEMO credits have no monetary value. 18+ only.
      </AppText>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  notice: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.s12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.3)",
    backgroundColor: "rgba(233,196,106,0.08)",
  },
  balanceRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.s12,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.hairline,
  },
  balanceValue: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  balanceText: { fontSize: 15 },
  limitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.s12,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.3)",
  },
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.s12,
    borderRadius: radius.md,
    backgroundColor: "rgba(233,196,106,0.08)",
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.3)",
  },
  statusError: { backgroundColor: "rgba(229,72,77,0.1)", borderColor: "rgba(229,72,77,0.35)" },
  grid: { gap: spacing.s12 },
  pack: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.hairline,
    ...shadows.e1,
  },
  dimmed: { opacity: 0.4 },
  pressed: { opacity: 0.85, borderColor: palette.gold },
  stack: { height: 36 },
  stackCoin: { position: "absolute" },
  amountRow: { flexDirection: "row", alignItems: "baseline", gap: spacing.xs },
  packCoins: { fontSize: 22 },
  price: { color: palette.gold, fontFamily: fonts.bold },
});
