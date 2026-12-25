import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { AppText, Button } from "@/components/ui";
import type { Voucher } from "@/services/api";
import { formatCoins, formatCredits } from "@/config/brand";
import { fonts, gradients, palette, radius, shadows, spacing } from "@/theme";
import { StatusPill, voucherDisplayStatus } from "./StatusPill";
import { VoucherActions } from "./VoucherActions";

export function VoucherCard({ item }: { item: Voucher }) {
  const status = voucherDisplayStatus(item.mintStatus, item.status);
  const [acted, setActed] = useState(false);
  const credits = formatCredits(item.coinBalance);
  const date = new Date(item.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

  return (
    <LinearGradient
      colors={status === "ready" ? gradients.gold : [palette.hairlineStrong, palette.hairline]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.foil, status === "ready" && shadows.goldGlow]}
      testID={`voucher-${item.id}`}
    >
      <View style={styles.ticket}>
        <View style={styles.top}>
          <View style={styles.flex}>
            <AppText variant="overline" tone="gold">
              {item.received ? "Received voucher" : "Demo voucher"}
              {item.tokenId != null ? ` #${item.tokenId}` : ""}
            </AppText>
            <AppText style={styles.amount}>{credits}</AppText>
            <AppText variant="caption">
              {formatCoins(item.coinBalance)} coins · {date}
            </AppText>
          </View>
          <StatusPill status={status} />
        </View>

        <View style={styles.perforation}>
          <View style={[styles.notch, styles.notchLeft]} />
          <View style={styles.dash} />
          <View style={[styles.notch, styles.notchRight]} />
        </View>

        <View style={styles.bottom}>
          {status === "creating" && (
            <View style={styles.progress}>
              <ActivityIndicator size="small" color={palette.textDim} />
              <AppText variant="bodySmall">Minting your voucher on the demo chain.</AppText>
            </View>
          )}
          {status === "failed" && <AppText variant="bodySmall">This voucher couldn't be minted.</AppText>}
          {status === "refunded" && <AppText variant="bodySmall">It couldn't be minted, so the coins went back to your balance.</AppText>}
          {item.statusError && <AppText variant="bodySmall">{item.statusError.message}</AppText>}
          {(status === "ready" || acted) && item.tokenId != null && (
            <VoucherActions tokenId={item.tokenId} coins={item.coinBalance} onStart={() => setActed(true)} />
          )}
          {item.tokenId != null && status !== "gone" && (
            <Button
              label="View record and verify"
              variant="ghost"
              size="sm"
              icon="document-text-outline"
              onPress={() => router.push(`/voucher/${item.tokenId}` as never)}
              testID={`voucher-open-${item.tokenId}`}
            />
          )}
        </View>
      </View>
    </LinearGradient>
  );
}

const NOTCH = 14;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  foil: { borderRadius: radius.lg, padding: 1.5 },
  ticket: { borderRadius: radius.lg - 1, backgroundColor: palette.surface, overflow: "hidden" },
  top: { flexDirection: "row", alignItems: "flex-start", gap: spacing.s12, padding: spacing.md, paddingBottom: spacing.s12 },
  amount: { fontFamily: fonts.displayBlack, fontSize: 28, lineHeight: 36, color: palette.gold, letterSpacing: 0.5 },
  perforation: { height: NOTCH, flexDirection: "row", alignItems: "center" },
  notch: { width: NOTCH, height: NOTCH, borderRadius: NOTCH / 2, backgroundColor: palette.bg },
  notchLeft: { marginLeft: -NOTCH / 2 },
  notchRight: { marginRight: -NOTCH / 2 },
  dash: { flex: 1, marginHorizontal: spacing.xs, borderTopWidth: 1, borderStyle: "dashed", borderColor: palette.hairlineStrong },
  bottom: { padding: spacing.md, paddingTop: spacing.s12, gap: spacing.sm },
  progress: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
