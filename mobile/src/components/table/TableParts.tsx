import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AppText, Sheet, Surface } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import { COMMITMENT_COPY, fairStatus } from "@/services/commitment";
import { fonts, palette, spacing } from "@/theme";
import { roundOk, type FairRound } from "./useOneShotTable";

/** The usual caption grey is too faint on green felt. */
export const feltCaption = { color: "rgba(245,241,232,0.78)" } as const;

const yes = (b: boolean) => (b ? "Matches" : "Does not match");

/** Provably-fair verdict for one-shot tables. */
export function FairRoundSheet({
  visible,
  onClose,
  fair,
  nextHash,
  outcome,
  formula,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  fair: FairRound | null;
  nextHash: string | null;
  /** The result in words, for example "Banker 7, Player 4". */
  outcome: string;
  formula: string;
  testID: string;
}) {
  const [open, setOpen] = useState(false);
  const status = fair ? fairStatus(roundOk(fair.check), fair.commitment) : null;
  const look = {
    verified: { icon: "shield-checkmark", color: palette.emerald, title: "This round was fair" },
    unchecked: { icon: "help-circle", color: palette.warn, title: "Commitment not checked" },
    failed: { icon: "warning", color: palette.danger, title: "Verification failed" },
    none: { icon: "lock-closed", color: palette.gold, title: "Next round is locked in" },
  } as const;
  const l = look[status ?? "none"];
  const body = {
    verified: `Before you bet, the table locked in a secret seed and showed you its fingerprint. Afterwards it revealed the seed, and this device worked out the result again: ${outcome}. It matches, and so does the payout.`,
    unchecked: COMMITMENT_COPY.unchecked,
    failed: "The result, the payout or the seed fingerprint did not match. Do not trust this round.",
    none: "The table has already committed to the seed for your next round, before you place any bets. Come back after the round to see it checked.",
  }[status ?? "none"];
  return (
    <Sheet visible={visible} onClose={onClose} title="Fair round check" subtitle="Every result is checked on your device" testID={testID}>
      <Surface border={status === "verified" ? "gold" : "hairline"} style={styles.verdict}>
        <Ionicons name={l.icon} size={28} color={l.color} />
        <View style={styles.flex}>
          <AppText variant="heading3">{l.title}</AppText>
          <AppText variant="bodySmall">{body}</AppText>
        </View>
      </Surface>
      <Pressable onPress={() => setOpen((o) => !o)} style={styles.disclosure} accessibilityRole="button" accessibilityState={{ expanded: open }} testID={`${testID}-details`}>
        <AppText variant="overline">Technical details</AppText>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={palette.textDim} />
      </Pressable>
      {open ? (
        <View style={styles.details}>
          {fair ? (
            <>
              <Row k="Seed and its fingerprint" v={yes(fair.check.seedHashMatches)} />
              <Row k="Fingerprint published before the round" v={fair.commitment === "checked" ? "Yes" : fair.commitment === "mismatch" ? "No, it differed" : "Not checked"} />
              <Row k="Result recomputed" v={yes(fair.check.outcomeMatches)} />
              <Row k="Payout recomputed" v={yes(fair.check.payoutMatches)} />
              <Row k="Server seed (revealed)" v={fair.serverSeed} mono />
              <Row k="Server seed hash (committed)" v={fair.serverSeedHash} mono />
              <Row k="Client seed" v={fair.clientSeed} mono />
              <Row k="Nonce" v={String(fair.nonce)} mono />
            </>
          ) : null}
          {nextHash ? <Row k="Next round commitment" v={nextHash} mono /> : null}
          <AppText variant="caption">{formula} Commitment = keccak256(serverSeed).</AppText>
        </View>
      ) : null}
    </Sheet>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <View style={styles.row}>
      <AppText variant="caption">{k}</AppText>
      <AppText variant={mono ? "mono" : "bodyStrong"} selectable>
        {v}
      </AppText>
    </View>
  );
}

/** One line of a rules sheet: what it is, how it wins, what it pays. */
export function PayRow({ name, how, pays }: { name: string; how: string; pays: string }) {
  return (
    <View style={styles.payRow}>
      <View style={styles.flex}>
        <AppText variant="bodyStrong">{name}</AppText>
        <AppText variant="caption">{how}</AppText>
      </View>
      <AppText style={styles.pays}>{pays}</AppText>
    </View>
  );
}

/** Net result in words. Never celebrates when the round lost coins. */
export function NetLine({ net, wagered, returned, testID }: { net: number; wagered: number; returned: number; testID: string }) {
  const won = net > 0;
  return (
    <>
      <AppText style={[styles.title, won && { color: palette.emerald }]} testID={testID}>
        {won ? `+${formatCoins(net)} coins` : net === 0 ? "Stakes returned" : returned > 0 ? `Returned ${formatCoins(returned)} of ${formatCoins(wagered)}` : "No win this round"}
      </AppText>
      <AppText variant="caption" style={feltCaption}>
        {won ? `Returned ${formatCoins(returned)} on ${formatCoins(wagered)} bet` : `Net ${net === 0 ? "0" : `−${formatCoins(-net)}`} coins`}
      </AppText>
    </>
  );
}

export function TitleLine({ title, sub }: { title: string; sub?: string }) {
  return (
    <>
      <AppText style={styles.title}>{title}</AppText>
      {sub ? <AppText variant="caption" style={feltCaption}>{sub}</AppText> : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: spacing.xs },
  verdict: { flexDirection: "row", gap: spacing.s12, alignItems: "flex-start" },
  disclosure: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: spacing.xs },
  details: { gap: spacing.sm },
  row: { gap: 2 },
  payRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.hairline,
  },
  pays: { fontFamily: fonts.heavy, fontSize: 16, color: palette.gold, fontVariant: ["tabular-nums"] },
  title: { fontFamily: fonts.display, fontSize: 15, color: palette.text, letterSpacing: 0.4 },
});
