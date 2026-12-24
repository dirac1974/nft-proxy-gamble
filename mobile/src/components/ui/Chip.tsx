import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { palette } from "@/theme";
import { Picture } from "@/components/art/Picture";
import type { PictureId } from "@/components/art/pictures";
import { AppText } from "./AppText";
import { haptic } from "./haptics";
import { playSound } from "@/services/soundService";

// Casino chip denominations → colour, like a real rack.
const CHIPS: { min: number; picture: PictureId; text: string }[] = [
  { min: 1000, picture: "chip_gold", text: "#2A1A00" },
  { min: 500, picture: "chip_violet", text: "#FBF8F1" },
  { min: 250, picture: "chip_orange", text: "#FBF8F1" },
  { min: 100, picture: "chip_black", text: "#FBF8F1" },
  { min: 50, picture: "chip_blue", text: "#FBF8F1" },
  { min: 25, picture: "chip_green", text: "#FBF8F1" },
  { min: 5, picture: "chip_red", text: "#FBF8F1" },
  { min: 0, picture: "chip_white", text: "#1A1A1A" },
];
const chipFor = (value: number) => CHIPS.find((c) => value >= c.min) ?? CHIPS[CHIPS.length - 1]!;

export function ChipGraphic({ value, size = 44, label }: { value: number; size?: number; label?: string }) {
  const c = chipFor(value);
  const text = label ?? (value >= 1000 ? `${value / 1000}K` : String(value));
  return (
    <View style={{ width: size, height: size }}>
      <Picture id={c.picture} width={size} height={size} />
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={styles.center}>
          <AppText style={[styles.value, { color: c.text, fontSize: size * (text.length > 3 ? 0.22 : 0.29) }]}>{text}</AppText>
        </View>
      </View>
    </View>
  );
}

interface ChipProps {
  value: number;
  selected?: boolean;
  disabled?: boolean;
  size?: number;
  onPress?: () => void;
  testID?: string;
}

export function Chip({ value, selected = false, disabled = false, size = 48, onPress, testID }: ChipProps) {
  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={() => {
        haptic("select");
        void playSound("ui_toggle");
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${value} coin chip`}
      accessibilityState={{ selected, disabled }}
      style={[styles.wrap, selected && styles.selected, disabled && styles.disabled]}
    >
      <ChipGraphic value={value} size={size} />
    </Pressable>
  );
}

interface ChipRackProps {
  values: number[];
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  maxAffordable?: number;
}

export function ChipRack({ values, value, onChange, disabled, maxAffordable }: ChipRackProps) {
  return (
    <View style={styles.rack}>
      {values.map((v) => (
        <Chip
          key={v}
          value={v}
          selected={v === value}
          disabled={disabled || (maxAffordable !== undefined && v > maxAffordable)}
          onPress={() => onChange(v)}
          testID={`chip-${v}`}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 999, padding: 3, borderWidth: 2, borderColor: "transparent" },
  selected: {
    borderColor: palette.gold,
    transform: [{ translateY: -4 }],
    shadowColor: palette.gold,
    shadowOpacity: 0.6,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  disabled: { opacity: 0.35 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  value: { fontFamily: "Inter_800ExtraBold", includeFontPadding: false },
  rack: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6 },
});
