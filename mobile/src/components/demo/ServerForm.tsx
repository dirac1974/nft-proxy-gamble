import React, { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { AppText, Button } from "@/components/ui";
import { useDemoStore } from "@/stores/demoStore";
import { fonts, palette, radius, spacing } from "@/theme";

/** "Demo server" address (native). Only loopback and private network addresses are accepted. */
export function ServerForm({ onSaved }: { onSaved?: () => void }) {
  const apiBase = useDemoStore((s) => s.apiBase);
  const setServer = useDemoStore((s) => s.setServer);
  const [value, setValue] = useState(apiBase);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    if (await setServer(value)) onSaved?.();
    else setError("Enter localhost or a private network address, for example http://192.168.1.20:3000.");
  };

  return (
    <View style={styles.form}>
      <AppText variant="overline">Demo server address</AppText>
      <TextInput
        value={value}
        onChangeText={setValue}
        onSubmitEditing={() => void save()}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={styles.input}
        placeholder="http://192.168.1.20:3000"
        placeholderTextColor={palette.textFaint}
        accessibilityLabel="Demo server address"
        testID="server-input"
      />
      {error && (
        <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">
          {error}
        </AppText>
      )}
      <Button label="Save and connect" onPress={() => void save()} fullWidth testID="server-save" />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.sm, alignSelf: "stretch" },
  input: {
    borderWidth: 1,
    borderColor: palette.hairlineStrong,
    borderRadius: radius.md,
    backgroundColor: palette.bgRaised,
    paddingHorizontal: spacing.s12,
    paddingVertical: spacing.s12,
    color: palette.text,
    fontFamily: fonts.medium,
    fontSize: 14,
  },
});
