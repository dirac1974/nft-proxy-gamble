import React, { useEffect } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppText, Button } from "@/components/ui";
import { ServerForm } from "./ServerForm";
import { useDemoStore } from "@/stores/demoStore";
import { BRAND, DEMO_NOTICE } from "@/config/brand";
import { fonts, palette, spacing } from "@/theme";

/** Nothing renders until the server has proven it is a demo on the local chain. */
export function DemoGate({ children }: { children: React.ReactNode }) {
  const status = useDemoStore((s) => s.status);
  const error = useDemoStore((s) => s.error);
  const load = useDemoStore((s) => s.load);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === "ready") return <>{children}</>;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.card} testID={`demo-gate-${status}`}>
        <AppText style={styles.wordmark}>{BRAND.wordmark}</AppText>
        {status === "loading" ? (
          <ActivityIndicator color={palette.gold} accessibilityLabel="Connecting to the demo server" />
        ) : (
          <>
            <Ionicons name={status === "refused" ? "lock-closed-outline" : "cloud-offline-outline"} size={40} color={palette.textDim} />
            <AppText variant="heading2" align="center">
              {status === "refused" ? "Refusing to start" : "Can't reach the demo server"}
            </AppText>
            <AppText variant="body" tone="dim" align="center" accessibilityRole="alert">
              {error}
            </AppText>
            <Button label="Try again" variant="secondary" onPress={() => void load()} fullWidth testID="demo-retry" />
            {Platform.OS !== "web" && <ServerForm />}
          </>
        )}
        <AppText variant="caption" align="center">
          {DEMO_NOTICE}
        </AppText>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: spacing.lg },
  card: { width: "100%", maxWidth: 400, alignItems: "center", gap: spacing.md },
  wordmark: { fontFamily: fonts.displayBlack, fontSize: 28, lineHeight: 36, letterSpacing: 8, color: palette.gold },
});
