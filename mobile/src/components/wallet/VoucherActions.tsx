import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import type { Address } from "viem";
import { AppText, Button } from "@/components/ui";
import { TransferModal } from "@/components/TransferModal";
import { redeemVoucher, transferVoucher } from "@/services/voucherChain";
import { formatCredits } from "@/config/brand";
import { palette, spacing } from "@/theme";

type TxStatus = "idle" | "pending" | "redeemed" | "sent" | "failed";

/**
 * Redeem with the casino, or send to another demo wallet. Both are on-chain transactions.
 * `onStart` fires before either one. The parent must keep this mounted from then on: the voucher stops being
 * "ready" the moment it succeeds, and unmounting here would take the confirmation away with it.
 */
export function VoucherActions({ tokenId, coins, onStart }: { tokenId: string; coins: number; onStart: () => void }) {
  const [status, setStatus] = useState<TxStatus>("idle");
  const [transferOpen, setTransferOpen] = useState(false);
  const qc = useQueryClient();
  const credits = formatCredits(coins);

  const changed = async () => {
    await Promise.all(
      [["nfts"], ["voucher", tokenId]].map((queryKey) => qc.invalidateQueries({ queryKey })),
    );
  };

  const redeem = async () => {
    onStart();
    setStatus("pending");
    try {
      await redeemVoucher(BigInt(tokenId));
      setStatus("redeemed");
      await changed();
    } catch (e) {
      if (__DEV__) console.warn("[redeem]", e instanceof Error ? e.message : e);
      setStatus("failed");
    }
  };

  const send = async (to: string) => {
    onStart();
    await transferVoucher(BigInt(tokenId), to as Address);
    setStatus("sent");
    await changed();
  };

  return (
    <View style={styles.wrap}>
      {status === "idle" && (
        <View style={styles.row}>
          <Button
            label={`Redeem ${credits}`}
            onPress={() => void redeem()}
            size="sm"
            style={styles.flex}
            testID={`redeem-${tokenId}`}
          />
          <Button
            label="Send"
            variant="secondary"
            size="sm"
            icon="paper-plane-outline"
            onPress={() => setTransferOpen(true)}
            accessibilityLabel="Send voucher to another demo wallet"
            testID={`transfer-${tokenId}`}
          />
        </View>
      )}
      {status === "pending" && (
        <View style={styles.progress} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={palette.gold} />
          <AppText variant="bodyStrong">Redeeming on the demo chain…</AppText>
        </View>
      )}
      {status === "redeemed" && (
        <View style={styles.progress} testID="redeem-done">
          <Ionicons name="checkmark-circle" size={18} color={palette.emerald} />
          <AppText variant="bodyStrong" tone="win" style={styles.flex}>
            Redeemed. {credits} sent to your demo wallet.
          </AppText>
        </View>
      )}
      {status === "sent" && (
        <View style={styles.progress} testID="transfer-done">
          <Ionicons name="checkmark-circle" size={18} color={palette.emerald} />
          <AppText variant="bodyStrong" style={styles.flex}>
            Voucher sent.
          </AppText>
        </View>
      )}
      {status === "failed" && (
        <View style={styles.progress} accessibilityRole="alert">
          <AppText variant="bodySmall" tone="danger" style={styles.flex}>
            Redemption didn't go through. Your voucher is unchanged.
          </AppText>
          <Button label="Try again" size="sm" variant="secondary" onPress={() => void redeem()} />
        </View>
      )}
      <TransferModal visible={transferOpen} coinAmount={coins} onClose={() => setTransferOpen(false)} onConfirm={send} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch" },
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.sm },
  progress: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 36 },
});
