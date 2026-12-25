import React, { useEffect, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { AppText, Button, Sheet } from "@/components/ui";
import { DEMO_WALLET_WARNING, hasDemoWallet, signIn } from "@/services/demoWallet";
import {
  WalletError,
  browserWalletsPossible,
  connectBrowserWallet,
  useBrowserWallets,
  walletErrorText,
  type BrowserWallet,
} from "@/services/browserWallet";
import { useWalletStore } from "@/stores/walletStore";
import { DEMO_NOTICE } from "@/config/brand";
import { palette, radius, spacing } from "@/theme";

function friendlyError(e: unknown): string {
  const known = walletErrorText(e);
  if (known) return known;
  if ((e as { status?: number } | null)?.status === 429) return "Too many sign-in attempts. Wait a minute and try again.";
  const msg = (e instanceof Error ? e.message : String(e)).toLowerCase();
  if (msg.includes("nonce expired")) return "That sign-in request ran out of time. Please try again.";
  if (msg.includes("network request failed") || msg.includes("failed to fetch") || msg.includes("timeout")) {
    return "We can't reach the demo server. Check that it is running and try again.";
  }
  return "Sign-in didn't work. Please try again.";
}

function WalletRow({ wallet, busy, disabled, onPress }: { wallet: BrowserWallet; busy: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Connect ${wallet.name}`}
      accessibilityState={{ disabled, busy }}
      testID={`wallet-${wallet.id}`}
      style={(s) => [styles.wallet, (s as { hovered?: boolean }).hovered && styles.walletHover, disabled && !busy && styles.dim]}
    >
      {wallet.icon ? (
        <Image source={{ uri: wallet.icon }} style={styles.icon} accessibilityIgnoresInvertColors />
      ) : (
        <Ionicons name="wallet-outline" size={26} color={palette.gold} />
      )}
      <AppText variant="bodyStrong" style={styles.flex}>
        {wallet.name}
      </AppText>
      <AppText variant="bodySmall" tone="gold">
        {busy ? "Check your wallet…" : "Connect"}
      </AppText>
    </Pressable>
  );
}

function BrowserWallets({ busy, onConnect }: { busy: string | null; onConnect: (w: BrowserWallet) => void }) {
  const wallets = useBrowserWallets();
  if (Platform.OS !== "web") {
    return <AppText variant="bodySmall">MetaMask and other browser wallets connect in the web version of this demo.</AppText>;
  }
  if (!browserWalletsPossible()) {
    return (
      <AppText variant="bodySmall" testID="wallets-need-localhost">
        MetaMask and other browser wallets connect when the demo is opened at localhost, on the computer that runs it.
      </AppText>
    );
  }
  if (wallets.length === 0) {
    return (
      <AppText variant="bodySmall" testID="wallets-none">
        No wallet extension found. Install MetaMask, Rabby, Coinbase Wallet or a similar one in this browser, then reload.
      </AppText>
    );
  }
  return (
    <>
      {wallets.map((w) => (
        <WalletRow key={w.id} wallet={w} busy={busy === w.id} disabled={busy !== null} onPress={() => onConnect(w)} />
      ))}
      <AppText variant="bodySmall" testID="browser-wallet-warning">
        Use an account that holds nothing of value. You'll be asked to share its address, add the demo's test network and sign
        in. Never enter your secret recovery phrase on any website.
      </AppText>
    </>
  );
}

const DEMO_KEY = "demo-key";

export function DemoWalletSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [exists, setExists] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // which wallet is connecting
  const error = useWalletStore((s) => s.connectionError);
  const setError = useWalletStore((s) => s.setConnectionError);
  const qc = useQueryClient();

  useEffect(() => {
    if (!visible) return;
    setError(null);
    void hasDemoWallet().then(setExists);
  }, [visible, setError]);

  const start = async (id: string, connect: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      // Before, not after: signing in starts the balance and licence requests, and clearing the cache then would
      // drop them in flight and leave the lobby without data until the next poll.
      qc.clear();
      await connect();
      onClose();
    } catch (e) {
      if (__DEV__ && !(e instanceof WalletError)) console.warn("[connect]", e);
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Connect a wallet" testID="wallet-sheet">
      <View style={styles.row}>
        <Ionicons name="key-outline" size={22} color={palette.gold} />
        <AppText variant="bodySmall" style={styles.flex}>
          A key is created on this device and used only on a local test chain. It signs you in and holds your vouchers. There is
          nothing to install.
        </AppText>
      </View>
      <View style={styles.warning} accessibilityRole="alert">
        <Ionicons name="warning-outline" size={18} color={palette.warn} />
        <AppText variant="bodyStrong" style={styles.flex} testID="wallet-warning">
          {DEMO_WALLET_WARNING}
        </AppText>
      </View>
      <Button
        label={exists ? "Sign in with demo wallet" : "Create demo wallet"}
        onPress={() => void start(DEMO_KEY, signIn)}
        loading={busy === DEMO_KEY}
        disabled={busy !== null}
        fullWidth
        size="lg"
        testID="create-demo-wallet"
      />
      <View style={styles.or}>
        <View style={styles.line} />
        <AppText variant="overline">Or use your own wallet</AppText>
        <View style={styles.line} />
      </View>
      <BrowserWallets busy={busy} onConnect={(w) => void start(w.id, () => connectBrowserWallet(w))} />
      {error && (
        <AppText variant="bodySmall" tone="danger" accessibilityRole="alert" testID="wallet-error">
          {error}
        </AppText>
      )}
      <AppText variant="caption" align="center">
        {DEMO_NOTICE}
      </AppText>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  or: { flexDirection: "row", alignItems: "center", gap: spacing.s12 },
  line: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: palette.hairlineStrong },
  wallet: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.s12,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.hairlineStrong,
    backgroundColor: palette.surface,
  },
  walletHover: { backgroundColor: palette.surfaceHi },
  dim: { opacity: 0.5 },
  icon: { width: 28, height: 28, borderRadius: 6 },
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
