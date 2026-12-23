import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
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

/** Native modals are drawn above the app, so each one carries its own copy. */
export function ModalRibbon() {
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
