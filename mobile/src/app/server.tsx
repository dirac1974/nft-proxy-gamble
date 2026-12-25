import React from "react";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { ServerForm } from "@/components/demo/ServerForm";
import { AppText, Button } from "@/components/ui";
import { useWalletStore } from "@/stores/walletStore";
import { palette, spacing } from "@/theme";

/** "Demo server": where the native apps find the API. Loopback or private LAN only. */
export default function ServerScreen() {
  const qc = useQueryClient();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/profile"));
  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <View style={styles.body}>
        <AppText variant="title" accessibilityRole="header">
          Demo server
        </AppText>
        <AppText variant="bodySmall">
          Android emulator: http://10.0.2.2:3000. iOS simulator: http://localhost:3000. A phone on the same network: the address
          printed by the launcher when started with --lan.
        </AppText>
        <ServerForm
          onSaved={() => {
            // A session from the old server means nothing on the new one.
            qc.clear();
            void useWalletStore.getState().disconnect();
            back();
          }}
        />
        <Button label="Back" variant="ghost" onPress={back} fullWidth testID="server-back" />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  body: { padding: spacing.lg, gap: spacing.md, width: "100%", maxWidth: 480, alignSelf: "center" },
});
