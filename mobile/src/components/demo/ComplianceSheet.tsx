import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AppText, Button, Sheet, haptic } from "@/components/ui";
import { complianceApi, type ComplianceStep } from "@/services/api";
import { useDemoStore } from "@/stores/demoStore";
import { useWalletStore } from "@/stores/walletStore";
import { DEMO_NOTICE } from "@/config/brand";
import { palette, radius, spacing } from "@/theme";

export const COMPLIANCE_KEY = ["compliance"] as const;

export function useCompliance(enabled = true) {
  const isAuthenticated = useWalletStore((s) => s.isAuthenticated);
  return useQuery({ queryKey: COMPLIANCE_KEY, queryFn: complianceApi.status, enabled: isAuthenticated && enabled });
}

function StepCard({
  index,
  title,
  body,
  done,
  children,
  testID,
}: {
  index: number;
  title: string;
  body: string;
  done: boolean;
  children?: React.ReactNode;
  testID: string;
}) {
  return (
    <View style={[styles.card, done && styles.cardDone]} testID={testID}>
      <View style={styles.cardHead}>
        <View style={[styles.num, done && styles.numDone]}>
          {done ? (
            <Ionicons name="checkmark" size={16} color={palette.goldInk} />
          ) : (
            <AppText variant="caption" tone="gold">
              {index}
            </AppText>
          )}
        </View>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{title}</AppText>
          <AppText variant="bodySmall">{body}</AppText>
        </View>
        <AppText variant="caption">{done ? "Passed" : "Required"}</AppText>
      </View>
      {children}
    </View>
  );
}

/** Three labelled, simulated licence checks. Nothing is verified about the person. */
export function ComplianceSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const regions = useDemoStore((s) => s.config?.regions) ?? [];
  const qc = useQueryClient();
  const status = useCompliance(visible);
  // One queue, in the order pressed. Switching the choices off during a save would silently drop a quick press.
  const run = useMutation({
    scope: { id: "compliance" },
    mutationFn: ({ step, region }: { step: ComplianceStep; region?: string }) => complianceApi.simulate(step, region),
    onSuccess: async () => {
      haptic("select");
      await qc.invalidateQueries({ queryKey: COMPLIANCE_KEY });
    },
  });
  const s = status.data;
  const complete = !!s && s.identity && s.age && s.regionLicensed;

  return (
    <Sheet visible={visible} onClose={onClose} title="Licence checks" subtitle="Simulated: no documents, no real verification" testID="compliance-sheet">
      <AppText variant="bodySmall">
        {DEMO_NOTICE} A licensed operator would have to run these checks before you could play. Betting and buying need age and
        region; cashing out also needs identity.
      </AppText>

      {status.isError && (
        <View style={styles.error} accessibilityRole="alert">
          <AppText variant="bodySmall" style={styles.flex}>
            Couldn't load your check status.
          </AppText>
          <Button label="Retry" size="sm" variant="secondary" onPress={() => void status.refetch()} />
        </View>
      )}
      {status.isLoading && <ActivityIndicator color={palette.gold} />}

      {s && (
        <>
          <StepCard index={1} title="Identity check (simulated)" body="Stands in for ID verification." done={s.identity} testID="compliance-step-identity">
            {!s.identity && (
              <Button label="Simulate identity check" size="sm" variant="secondary" onPress={() => run.mutate({ step: "identity" })} testID="compliance-identity" />
            )}
          </StepCard>
          <StepCard index={2} title="Age check (simulated)" body="Stands in for proof that you are 18 or older." done={s.age} testID="compliance-step-age">
            {!s.age && (
              <Button label="Simulate age check" size="sm" variant="secondary" onPress={() => run.mutate({ step: "age" })} testID="compliance-age" />
            )}
          </StepCard>
          <StepCard index={3} title="Region check (simulated)" body="Pick a fictional region. Only licensed regions can play." done={s.regionLicensed} testID="compliance-step-region">
            <View style={styles.regions} accessibilityRole="radiogroup">
              {regions.map((r) => {
                const selected = s.region === r.code;
                return (
                  <Pressable
                    key={r.code}
                    onPress={() => run.mutate({ step: "region", region: r.code })}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={r.name}
                    testID={`compliance-region-${r.code}`}
                    style={[styles.region, selected && (r.licensed ? styles.regionOk : styles.regionNo)]}
                  >
                    <Ionicons
                      name={selected ? "radio-button-on" : "radio-button-off"}
                      size={16}
                      color={selected ? (r.licensed ? palette.emerald : palette.danger) : palette.textFaint}
                    />
                    <AppText variant="bodySmall" style={styles.regionName}>
                      {r.name}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            {s.region && !s.regionLicensed && (
              <AppText variant="bodySmall" tone="danger" accessibilityRole="alert" testID="compliance-region-blocked">
                This region is not licensed, so play, purchases and cash-out are refused.
              </AppText>
            )}
          </StepCard>
        </>
      )}

      {run.isError && (
        <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">
          That check didn't save. Please try again.
        </AppText>
      )}

      <Button label={complete ? "Continue" : "Close"} variant={complete ? "primary" : "ghost"} onPress={onClose} fullWidth testID="compliance-done" />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    gap: spacing.s12,
    padding: spacing.s12,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.hairline,
  },
  cardDone: { borderColor: "rgba(43,212,143,0.35)" },
  cardHead: { flexDirection: "row", alignItems: "center", gap: spacing.s12 },
  num: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(233,196,106,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  numDone: { backgroundColor: palette.emerald, borderColor: palette.emerald },
  regions: { gap: spacing.sm },
  region: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 40,
    paddingHorizontal: spacing.s12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.hairlineStrong,
  },
  regionOk: { borderColor: palette.emerald, backgroundColor: "rgba(43,212,143,0.1)" },
  regionNo: { borderColor: palette.danger, backgroundColor: "rgba(229,72,77,0.1)" },
  regionName: { color: palette.text, flex: 1 },
  error: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
