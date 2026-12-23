import React from "react";
import { COMMITMENT_COPY, type FairStatus } from "@/services/commitment";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fonts, palette, radius, spacing } from "@/theme";
import { AppText } from "@/components/ui";

interface VerificationBadgeProps {
  passed: boolean;
  testID?: string;
  status?: FairStatus;
}

export function VerificationBadge({ passed, testID = "verification-badge", status }: VerificationBadgeProps) {
  const unchecked = status === "unchecked";
  const color = unchecked ? palette.warn : passed ? palette.emerald : palette.danger;
  const title = unchecked ? "Commitment not checked" : passed ? "Verified fair" : "Verification failed";
  return (
    <View
      style={[styles.wrap, passed ? styles.pass : styles.fail]}
      testID={testID}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={title}
    >
      <View style={[styles.ring, { borderColor: color }]}>
        <Ionicons name={passed ? "shield-checkmark" : "shield-outline"} size={36} color={color} />
      </View>
      <AppText style={[styles.title, { color }]}>{title}</AppText>
      <AppText variant="bodySmall" align="center">
        {unchecked
          ? COMMITMENT_COPY.unchecked
          : passed
            ? "The cards and the payout match the deck the server committed to before the deal."
            : "The cards, the payout or the seed fingerprint did not match."}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  pass: { backgroundColor: "rgba(43,212,143,0.08)", borderColor: "rgba(43,212,143,0.35)" },
  fail: { backgroundColor: "rgba(229,72,77,0.08)", borderColor: "rgba(229,72,77,0.35)" },
  ring: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.25)",
  },
  title: { fontFamily: fonts.display, fontSize: 20, letterSpacing: 0.5 },
});
