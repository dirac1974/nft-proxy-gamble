import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { AppText, Button, Sheet } from "@/components/ui";
import { DEMO_WALLET_WARNING, hasDemoWallet, signIn } from "@/services/demoWallet";
import { useWalletStore } from "@/stores/walletStore";
import { DEMO_NOTICE } from "@/config/brand";
import { palette, radius, spacing } from "@/theme";

function friendlyError(raw: string): string {
  const msg = raw.toLowerCase();
  if (msg.includes("network request failed") || msg.includes("failed to fetch") || msg.includes("timeout")) {
    return "We can't reach the demo server. Check that it is running and try again.";
  }
  return "Sign-in didn't work. Please try again.";
}

export function DemoWalletSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [exists, setExists] = useState(false);
  const [busy, setBusy] = useState(false);
  const error = useWalletStore((s) => s.connectionError);
  const setError = useWalletStore((s) => s.setConnectionError);
  const qc = useQueryClient();

  useEffect(() => {
    if (!visible) return;
    setError(null);
    void hasDemoWallet().then(setExists);
  }, [visible, setError]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      // Before, not after: signing in starts the balance and licence requests, and clearing the cache then would
      // drop them in flight and leave the lobby without data until the next poll.
      qc.clear();
      await signIn();
      onClose();
    } catch (e) {
      setError(friendlyError(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Demo wallet" testID="wallet-sheet">
      <View style={styles.row}>
        <Ionicons name="key-outline" size={22} color={palette.gold} />
        <AppText variant="bodySmall" style={styles.flex}>
          A key is created on this device and used only on a local test chain. It signs you in and holds your vouchers. There is
          nothing to install and no existing wallet is touched.
        </AppText>
      </View>
      <View style={styles.warning} accessibilityRole="alert">
        <Ionicons name="warning-outline" size={18} color={palette.warn} />
        <AppText variant="bodyStrong" style={styles.flex} testID="wallet-warning">
          {DEMO_WALLET_WARNING}
        </AppText>
      </View>
      {error && (
        <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      )}
      <Button
        label={exists ? "Sign in with demo wallet" : "Create demo wallet"}
        onPress={() => void start()}
        loading={busy}
        fullWidth
        size="lg"
        testID="create-demo-wallet"
      />
      <AppText variant="caption" align="center">
        {DEMO_NOTICE}
      </AppText>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: spacing.s12, alignItems: "flex-start" },
  warning: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
    padding: spacing.s12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(245,165,36,0.45)",
    backgroundColor: "rgba(245,165,36,0.1)",
  },
});
