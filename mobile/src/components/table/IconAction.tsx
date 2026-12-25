import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppText, haptic } from "@/components/ui";
import { playSound, type SfxKey } from "@/services/soundService";
import { fonts, palette } from "@/theme";

/** Small round control under a betting table: undo, clear, rebet, double. */
export function IconAction({
  icon,
  text,
  label,
  a11yLabel,
  sound = "ui_tap",
  onPress,
  disabled,
  active,
  testID,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  text?: string;
  label: string;
  a11yLabel?: string;
  /** false when the action plays its own semantic sound (chip place / collect). */
  sound?: SfxKey | false;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={() => {
        haptic("light");
        if (sound) void playSound(sound);
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel ?? label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      style={({ pressed }) => [styles.iconAction, disabled && styles.disabled, pressed && styles.pressed]}
      hitSlop={4}
    >
      <View style={[styles.iconCircle, active && styles.iconCircleActive]}>
        {icon ? (
          <Ionicons name={icon} size={18} color={active ? palette.goldInk : palette.goldLight} />
        ) : (
          <AppText style={styles.iconText}>{text}</AppText>
        )}
      </View>
      <AppText style={styles.iconLabel}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  iconAction: { alignItems: "center", width: 44, gap: 2 },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.45)",
  },
  iconCircleActive: { backgroundColor: palette.gold, borderColor: palette.goldLight },
  iconText: { fontFamily: fonts.heavy, fontSize: 15, color: palette.goldLight },
  iconLabel: { fontFamily: fonts.semibold, fontSize: 9.5, color: palette.textDim, letterSpacing: 0.3 },
  disabled: { opacity: 0.35 },
  pressed: { transform: [{ scale: 0.94 }] },
});
