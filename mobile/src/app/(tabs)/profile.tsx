import React, { useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AppText, Badge, Button, ListRow, ListSection, haptic } from "@/components/ui";
import { copyText } from "@/components/wallet/clipboard";
import { ResponsibleGamingSection } from "@/components/shell/ResponsibleGamingSection";
import { useWalletStore } from "@/stores/walletStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useUiStore } from "@/stores/uiStore";
import { useCompliance } from "@/components/demo/ComplianceSheet";
import { useTabBarPad } from "@/components/layout/useLayout";
import { DEMO_WALLET_WARNING, signOut } from "@/services/demoWallet";
import { showInWallet, useBrowserWallets, walletErrorText } from "@/services/browserWallet";
import { useDemoStore } from "@/stores/demoStore";
import { adminApi } from "@/services/api";
import { DEMO_NOTICE } from "@/config/brand";
import { fonts, palette, spacing } from "@/theme";

const APP_VERSION = "0.3.0";

type ToggleKey = "soundOn" | "voiceOn" | "hapticsOn" | "reduceMotion";

function avatarColors(address: string): [string, string] {
  let h = 0;
  for (let i = 2; i < address.length; i++) h = (h * 31 + address.charCodeAt(i)) % 360;
  return [`hsl(${h}, 55%, 52%)`, `hsl(${(h + 50) % 360}, 60%, 32%)`];
}

function GoldSwitch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Switch
      value={value}
      onValueChange={(v) => {
        haptic("select");
        onChange(v);
      }}
      trackColor={{ false: palette.surfaceHi, true: palette.goldDeep }}
      thumbColor={Platform.OS === "android" ? (value ? palette.gold : palette.textDim) : undefined}
      ios_backgroundColor={palette.surfaceHi}
      accessibilityLabel={label}
    />
  );
}

export default function ProfileScreen() {
  const { address, isAuthenticated, walletId } = useWalletStore();
  const browserWallet = useBrowserWallets().find((w) => w.id === walletId);
  const creditAddress = useDemoStore((s) => s.config?.creditAddress);
  const [walletNote, setWalletNote] = useState<string | null>(null);
  const settings = useSettingsStore();
  const openConnect = useUiStore((s) => s.openConnect);
  const tabPad = useTabBarPad();
  const askConfirm = useUiStore((s) => s.askConfirm);
  const openCompliance = useUiStore((s) => s.openCompliance);
  const apiBase = useDemoStore((s) => s.apiBase);
  const contract = useDemoStore((s) => s.config?.voucherAddress) ?? "";
  const compliance = useCompliance().data;
  const qc = useQueryClient();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const connected = isAuthenticated && !!address;
  const { data: isAdmin } = useQuery({ queryKey: ["is-admin", address], queryFn: adminApi.isAdmin, enabled: connected });
  const shortAddress = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : null;
  const initials = address ? address.slice(2, 4).toUpperCase() : "";
  const [c1, c2] = avatarColors(address ?? "0x00");

  const handleDisconnect = () =>
    askConfirm({
      title: "Sign out?",
      body: walletId
        ? "Your vouchers stay in your wallet. Connect the same account to come back to them."
        : "Your demo key stays on this device, so signing in again brings back the same wallet and vouchers.",
      confirmLabel: "Sign out",
      danger: true,
      onConfirm: () => void signOut().then(() => qc.clear()),
    });

  const handleCopy = () => {
    if (!address) return;
    if (copyText(address)) {
      haptic("success");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  const listCredits = async () => {
    if (!walletId || !creditAddress) return;
    setWalletNote(null);
    try {
      await showInWallet(walletId, { type: "ERC20", options: { address: creditAddress, symbol: "DEMO", decimals: 6 } });
    } catch (e) {
      setWalletNote(walletErrorText(e) ?? "Your wallet didn't add the token.");
    }
  };

  const toggle = (key: ToggleKey) => (v: boolean) => settings.set(key, v);


  return (
    <View style={styles.root}>
      <SafeAreaView edges={["top"]} style={styles.headerBar}>
        <AppText variant="title">Profile</AppText>
      </SafeAreaView>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[styles.content, { paddingBottom: tabPad + spacing.lg }]}
        showsVerticalScrollIndicator={false}
      >
        {connected ? (
          <View style={styles.identity} testID="profile-identity">
            <LinearGradient colors={[c1, c2]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.avatar}>
              <AppText style={styles.initials}>{initials}</AppText>
            </LinearGradient>
            <View style={styles.flex}>
              <View style={styles.addrRow}>
                <AppText variant="heading3">{shortAddress}</AppText>
                <Pressable
                  onPress={handleCopy}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Copy wallet address"
                  testID="copy-address"
                >
                  <Ionicons name={copied ? "checkmark" : "copy-outline"} size={16} color={palette.gold} />
                </Pressable>
              </View>
              <Badge label="Signed in" tone="success" icon="ellipse" />
            </View>
          </View>
        ) : (
          <View style={styles.identity}>
            <View style={[styles.avatar, styles.avatarEmpty]}>
              <Ionicons name="person" size={26} color={palette.textFaint} />
            </View>
            <View style={styles.flex}>
              <AppText variant="heading3">Not signed in</AppText>
              <AppText variant="bodySmall">A wallet signs you in to play and cash out.</AppText>
            </View>
            <Button label="Connect wallet" size="sm" onPress={openConnect} testID="profile-connect" />
          </View>
        )}

        {connected && (
          <ListSection title={walletId ? (browserWallet?.name ?? "Browser wallet") : "Demo wallet"}>
            <View style={styles.wallet}>
              <AppText style={styles.address} selectable testID="demo-address">
                {address}
              </AppText>
              <AppText variant="bodySmall" tone="gold">
                {walletId ? "Used here only on the demo's test network. Demo tokens have no value." : DEMO_WALLET_WARNING}
              </AppText>
            </View>
            {walletId && (
              <ListRow
                icon="add-circle-outline"
                label="Show DEMO credits in this wallet"
                detail={walletNote ?? undefined}
                onPress={() => void listCredits()}
                testID="wallet-add-credit"
              />
            )}
            <ListRow
              icon="shield-checkmark"
              label="Licence checks (simulated)"
              value={compliance ? (compliance.identity && compliance.age && compliance.regionLicensed ? "Passed" : "Incomplete") : ""}
              onPress={openCompliance}
              testID="profile-compliance"
            />
          </ListSection>
        )}

        {isAdmin ? (
          <ListSection title="Operator">
            <ListRow icon="options" label="Video poker pay tables" detail="Choose each game's pay table and return" onPress={() => router.push("/admin" as never)} testID="profile-admin" />
          </ListSection>
        ) : null}

        <ListSection title="Play">
          <ListRow icon="volume-high" label="Sound" right={<GoldSwitch value={settings.soundOn} onChange={toggle("soundOn")} label="Sound" />} />
          <ListRow
            icon="mic"
            label="Dealer voice"
            right={<GoldSwitch value={settings.voiceOn} onChange={toggle("voiceOn")} label="Dealer voice" />}
          />
          <ListRow
            icon="phone-portrait"
            label="Haptics"
            right={<GoldSwitch value={settings.hapticsOn} onChange={toggle("hapticsOn")} label="Haptics" />}
          />
          <ListRow
            icon="sparkles"
            label="Reduce motion"
            right={<GoldSwitch value={settings.reduceMotion} onChange={toggle("reduceMotion")} label="Reduce motion" />}
          />
        </ListSection>

        <ResponsibleGamingSection />

        {connected && (
          <ListSection title="Account">
            <ListRow icon="log-out-outline" label="Sign out" tone="danger" onPress={handleDisconnect} testID="disconnect" />
          </ListSection>
        )}

        <ListSection title="About">
          <ListRow icon="information-circle" label="Version" value={APP_VERSION} />
          {Platform.OS !== "web" && (
            <ListRow icon="server" label="Demo server" value={apiBase} onPress={() => router.push("/server" as never)} testID="profile-server" />
          )}
          <ListRow
            icon="construct"
            label="Advanced"
            onPress={() => setAdvancedOpen((v) => !v)}
            right={<Ionicons name={advancedOpen ? "chevron-up" : "chevron-down"} size={16} color={palette.textFaint} />}
            chevron={false}
          />
          {advancedOpen && <ListRow label="Network" value="Demo chain (local, 31337)" />}
          {advancedOpen && (
            <ListRow
              label="Voucher contract"
              value={contract.length > 20 ? `${contract.slice(0, 8)}…${contract.slice(-6)}` : contract}
            />
          )}
          {advancedOpen && <ListRow label="Fairness method" detail="keccak256 commit-reveal, per-user server-seed chain" />}
        </ListSection>

        <View style={styles.legal} testID="profile-notice">
          <AppText variant="bodyStrong" align="center">
            {DEMO_NOTICE}
          </AppText>
          <AppText variant="caption" align="center">
            Staking coins on chance and cashing out is gambling, shown here with simulated value only. 18+.
          </AppText>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  headerBar: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.s12, width: "100%", maxWidth: 720, alignSelf: "center" },
  wallet: { padding: spacing.md, gap: spacing.xs },
  address: { fontFamily: "monospace", fontSize: 12, color: palette.text },
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, gap: spacing.lg, width: "100%", maxWidth: 720, alignSelf: "center" },
  identity: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  avatar: { width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center" },
  avatarEmpty: { backgroundColor: palette.surfaceHi, borderWidth: 1, borderColor: palette.hairlineStrong },
  initials: { fontFamily: fonts.heavy, fontSize: 22, color: palette.text, letterSpacing: 1 },
  addrRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.xs },
  legal: { paddingHorizontal: spacing.md, gap: spacing.xs },
});
