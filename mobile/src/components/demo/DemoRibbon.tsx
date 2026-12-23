import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext, SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import { DEMO_RIBBON } from "@/config/brand";
import { fonts, palette } from "@/theme";

export const RIBBON_HEIGHT = 22;

// Read the context directly so a modal rendered without a provider (unit tests) still works.
const NoInsets = React.createContext<{ top: number } | null>(null);
const useTopInset = () => React.useContext(SafeAreaInsetsContext ?? NoInsets)?.top ?? 0;

function Bar({ top }: { top: number }) {
  return (
    <View style={[styles.bar, { paddingTop: top, height: RIBBON_HEIGHT + top }]} pointerEvents="none" testID="demo-ribbon">
      <Text style={styles.text} maxFontSizeMultiplier={1.2} accessibilityRole="header">
        {DEMO_RIBBON}
      </Text>
    </View>
  );
}

/** Always visible, not dismissible. Sits above every screen. (Web has its own file.) */
export function DemoRibbon() {
  return <Bar top={useTopInset()} />;
}

const METRICS = initialWindowMetrics ?? { frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } };

/**
 * The outermost element of every native Modal. A modal covers the whole display, so it measures its own safe area
 * (screens inherit one that starts below the ribbon, with no top inset) and carries its own copy of the ribbon.
 */
export function ModalRoot({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      {children}
      <ModalRibbon />
    </SafeAreaProvider>
  );
}

function ModalRibbon() {
  const top = useTopInset();
  return (
    <View style={styles.overlay} pointerEvents="none">
      <Bar top={top} />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 100 },
  bar: { backgroundColor: palette.rubyDeep, alignItems: "center", justifyContent: "center" },
  text: { fontFamily: fonts.bold, fontSize: 11, lineHeight: RIBBON_HEIGHT, letterSpacing: 1.4, color: palette.text },
});
