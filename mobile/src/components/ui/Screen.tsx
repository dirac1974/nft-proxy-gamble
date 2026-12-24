import React from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { Picture } from "@/components/art/Picture";
import { gradients, palette, spacing } from "@/theme";

const BACKDROP = { felt: "felt_green", teal: "felt_teal", night: "bg_keno" } as const;

interface ScreenProps {
  children: React.ReactNode;
  /** What lies behind the screen: plain, a green or teal card table, or the night sky. */
  variant?: "default" | keyof typeof BACKDROP;
  scroll?: boolean;
  edges?: Edge[];
  contentStyle?: ViewStyle;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  testID?: string;
  /** Centres header and content in a column; the background still fills the window. */
  maxWidth?: number;
}

export function Screen({
  children,
  variant = "default",
  scroll = false,
  edges = ["top"],
  contentStyle,
  header,
  footer,
  testID,
  maxWidth,
}: ScreenProps) {
  const { width, height } = useWindowDimensions();
  return (
    <View style={styles.root} testID={testID}>
      {variant === "default" ? (
        <LinearGradient colors={gradients.screen} start={{ x: 0.5, y: 0 }} end={{ x: 0.5, y: 1 }} style={StyleSheet.absoluteFill} />
      ) : (
        <>
          <View style={styles.behind} pointerEvents="none">
            <Picture id={`${BACKDROP[variant]}_${width > height ? "wide" : "tall"}`} width={width} height={height} cover />
          </View>
          <LinearGradient colors={["rgba(0,0,0,0.5)", "rgba(0,0,0,0)"]} style={styles.vignetteTop} pointerEvents="none" />
          <LinearGradient colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.5)"]} style={styles.vignetteBottom} pointerEvents="none" />
        </>
      )}
      <SafeAreaView style={[styles.flex, maxWidth ? [styles.column, { maxWidth }] : null]} edges={edges}>
        {header}
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[styles.content, contentStyle]}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, styles.content, contentStyle]}>{children}</View>
        )}
        {footer}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  column: { width: "100%", alignSelf: "center" },
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.lg },
  // Clipped here, not by the screen: a taller picture would let the browser scroll the header away.
  behind: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
  vignetteTop: { position: "absolute", top: 0, left: 0, right: 0, height: 140 },
  vignetteBottom: { position: "absolute", bottom: 0, left: 0, right: 0, height: 220 },
});
