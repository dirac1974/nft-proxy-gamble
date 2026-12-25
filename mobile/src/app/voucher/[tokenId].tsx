import React, { useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { SvgXml } from "react-native-svg";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AppText, Button, haptic } from "@/components/ui";
import { useLayout } from "@/components/layout/useLayout";
import { StatusPill, voucherDisplayStatus } from "@/components/wallet/StatusPill";
import { VoucherActions } from "@/components/wallet/VoucherActions";
import { voucherApi } from "@/services/api";
import { checkRecord, gameName, parseRecord, type PlayRecord } from "@/services/recordVerify";
import { readVoucher, svgForPhone, svgFromDataUri, type OnChainVoucher } from "@/services/voucherChain";
import { useDemoStore } from "@/stores/demoStore";
import { useWalletStore } from "@/stores/walletStore";
import { formatCoins, formatCredits } from "@/config/brand";
import { fonts, palette, radius, spacing } from "@/theme";

const ROUNDS_SHOWN = 25;

function recordErrorText(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === "CHAIN_RESET") return "This voucher is from an earlier demo chain that has since been reset, so its record can't be checked.";
  if (code === "RECORD_NOT_FOUND") return "No play record is stored for this voucher.";
  return "The record or the chain could not be read. Try again.";
}

function Row({ label, value, mono, testID }: { label: string; value: string; mono?: boolean; testID?: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="bodySmall">{label}</AppText>
      <AppText style={[styles.value, mono && styles.mono]} selectable testID={testID}>
        {value}
      </AppText>
    </View>
  );
}

function Panel({ title, children, testID }: { title: string; children: React.ReactNode; testID?: string }) {
  return (
    <View style={styles.panel} testID={testID}>
      <AppText variant="overline" accessibilityRole="header">
        {title}
      </AppText>
      {children}
    </View>
  );
}

function Artwork({ image }: { image: string }) {
  if (!image) return null;
  const xml = Platform.OS === "web" ? null : svgFromDataUri(image);
  return (
    <View style={styles.art} accessibilityLabel="Voucher artwork from the token metadata">
      {Platform.OS === "web" ? (
        <Image source={{ uri: image }} style={styles.artImage} resizeMode="contain" />
      ) : xml ? (
        <SvgXml xml={svgForPhone(xml)} width="100%" height="100%" />
      ) : null}
    </View>
  );
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "Start of account");
// Display only. The raw values are in the token's JSON.
const readable = (v: string) =>
  v === "wallet-cashout" ? "Wallet cash-out" : /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v) ? when(v) : v;
const signed = (n: number) => `${n > 0 ? "+" : ""}${formatCoins(n)}`;

function RecordView({ record }: { record: PlayRecord }) {
  const [all, setAll] = useState(false);
  const rounds = all ? record.rounds : record.rounds.slice(0, ROUNDS_SHOWN);
  return (
    <>
      <Panel title="Play record" testID="play-record">
        <Row label="Cashed out" value={`${formatCoins(record.coins)} coins`} />
        <Row label="Created" value={when(record.createdAt)} />
        <Row label="Covers" value={`${when(record.period.from)} to ${when(record.period.to)}`} />
        <Row label="Rounds played" value={formatCoins(record.totals.rounds)} />
        <Row label="Staked" value={`${formatCoins(record.totals.staked)} coins`} />
        <Row label="Won" value={`${formatCoins(record.totals.won)} coins`} />
        <Row label="Net" value={`${signed(record.totals.net)} coins`} />
        <Row label="Simulated purchases" value={`${record.purchases.count} (${formatCoins(record.purchases.coins)} coins)`} />
        <Row label="Previous record" value={record.previousRecordHash ?? "None (first voucher)"} mono />
      </Panel>
      <Panel title="By game">
        {record.games.length === 0 && <AppText variant="bodySmall">No rounds in this period.</AppText>}
        {record.games.map((g) => (
          <Row
            key={g.gameType}
            label={`${gameName(g.gameType)} (${g.gameType}) · ${g.rounds} ${g.rounds === 1 ? "round" : "rounds"}`}
            value={`staked ${formatCoins(g.staked)} · won ${formatCoins(g.won)}`}
          />
        ))}
      </Panel>
      {record.rounds.length > 0 && (
        <Panel title={`Every round (${record.rounds.length})`}>
          {rounds.map((r) => (
            <View key={r.id} style={styles.round}>
              <Row label={`${gameName(r.gameType)} · ${when(r.settledAt)}`} value={`${formatCoins(r.stake)} staked, ${formatCoins(r.payout)} paid`} />
              <AppText style={styles.seed} selectable numberOfLines={1}>
                seed hash {r.serverSeedHash} · client {r.clientSeed}
              </AppText>
            </View>
          ))}
          {record.rounds.length > ROUNDS_SHOWN && (
            <Button label={all ? "Show fewer" : `Show all ${record.rounds.length} rounds`} variant="ghost" size="sm" onPress={() => setAll(!all)} />
          )}
        </Panel>
      )}
    </>
  );
}

export default function VoucherScreen() {
  const { tokenId: param } = useLocalSearchParams<{ tokenId: string }>();
  const tokenId = /^\d{1,30}$/.test(param ?? "") ? String(param) : null;
  const address = useWalletStore((s) => s.address);
  const contract = useDemoStore((s) => s.config?.voucherAddress);
  const { isDesktop } = useLayout();
  const insets = useSafeAreaInsets();
  const [showJson, setShowJson] = useState(false);
  const [acted, setActed] = useState(false);

  const read = () => readVoucher(BigInt(tokenId!), (address as `0x${string}` | null) ?? null);
  const chain = useQuery({ queryKey: ["voucher", tokenId, "chain", address], queryFn: read, enabled: !!tokenId });
  const record = useQuery({ queryKey: ["voucher", tokenId, "record"], queryFn: () => voucherApi.record(tokenId!), enabled: !!tokenId });

  // Verification reads both sides again, then hashes on this device.
  const verify = useMutation({
    mutationFn: async () => {
      const [onChain, served] = await Promise.all([read(), voucherApi.record(tokenId!)]);
      return { ...checkRecord(served.canonical, onChain.recordHash, onChain.metadata?.attributes ?? []), chainHash: onChain.recordHash };
    },
    onSuccess: (r) => haptic(r.ok ? "success" : "error"),
  });

  const c: OnChainVoucher | undefined = chain.data;
  const missing = !tokenId || c?.status === "none";
  let parsed: PlayRecord | null = null;
  try {
    parsed = record.data ? parseRecord(record.data.canonical) : null;
  } catch {
    parsed = null;
  }
  const originalCoins = Number(c?.metadata?.attributes.find((a) => a.trait_type === "Coins")?.value ?? parsed?.coins ?? 0);
  const status = c ? voucherDisplayStatus("MINTED", c.status === "live" ? (c.held || !address ? null : "TRANSFERRED") : c.status) : null;

  const back = () => (router.canGoBack() ? router.back() : router.replace("/wallet"));

  const token = c && !missing && (
    <>
      <Panel title="On-chain voucher" testID="voucher-onchain">
        <Artwork image={c.metadata?.image ?? ""} />
        <AppText variant="heading3">{c.metadata?.name || `Voucher #${tokenId}`}</AppText>
        <AppText variant="bodySmall">{c.metadata?.description}</AppText>
        {status && (
          <View style={styles.statusRow} testID={`voucher-chain-status-${c.status}`}>
            <StatusPill status={status} />
            <AppText variant="bodySmall">
              {c.status === "live" ? (c.held ? "Held by your wallet" : "Held by another wallet") : `Token is ${c.status}`}
            </AppText>
          </View>
        )}
        {c.metadata?.attributes.map((a) => (
          <Row key={a.trait_type} label={a.trait_type} value={typeof a.value === "number" && a.trait_type !== "Minted" ? formatCoins(a.value) : readable(String(a.value))} mono={String(a.value).startsWith("0x")} />
        ))}
        <Row label="Token" value={`#${tokenId}`} />
        <Row label="Contract" value={contract ?? ""} mono />
      </Panel>
      {((c.status === "live" && c.held) || acted) && (
        <Panel title="Redeem or send">
          {c.status === "live" && c.held && (
            <AppText variant="bodySmall">
              Redeeming burns the voucher and pays {formatCredits(c.coinBalance)} credits from this casino. They have no
              monetary value.
            </AppText>
          )}
          <VoucherActions tokenId={tokenId!} coins={c.coinBalance || originalCoins} onStart={() => setActed(true)} />
        </Panel>
      )}
    </>
  );

  const verification = !missing && (
    <Panel title="Verify record">
      <AppText variant="bodySmall">
        The record's fingerprint was written into the voucher when it was minted. This recomputes it on your device and compares
        it with the chain. It also checks that the rounds, stakes and wins written in the NFT are the ones in the record.
      </AppText>
      <Button label="Verify record" icon="shield-checkmark-outline" onPress={() => verify.mutate()} loading={verify.isPending} fullWidth testID="verify-record" />
      {verify.data && (
        <View
          style={[styles.result, verify.data.ok ? styles.resultOk : styles.resultBad]}
          accessibilityRole="alert"
          testID={verify.data.ok ? "verify-result-ok" : "verify-result-fail"}
        >
          <View style={styles.statusRow}>
            <Ionicons name={verify.data.ok ? "checkmark-circle" : "close-circle"} size={22} color={verify.data.ok ? palette.emerald : palette.danger} />
            <AppText variant="bodyStrong" style={styles.flex}>
              {verify.data.ok ? "Verified: the record matches the chain." : "Does not match. This is not the record the voucher was minted with."}
            </AppText>
          </View>
          <Row label="Computed here" value={verify.data.computedHash} mono testID="verify-computed" />
          <Row label="On chain" value={verify.data.chainHash} mono testID="verify-onchain" />
          <Row label="Totals in the NFT" value={verify.data.matchesMetadata ? "Match the record" : "Do not match the record"} testID="verify-metadata" />
        </View>
      )}
      {verify.isError && (
        <AppText variant="bodySmall" tone="danger" accessibilityRole="alert">
          Couldn't verify. {recordErrorText(verify.error)}
        </AppText>
      )}
      {record.data && (
        <>
          <Pressable onPress={() => setShowJson((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showJson }} testID="record-json-toggle">
            <AppText variant="bodySmall" tone="gold">
              {showJson ? "Hide" : "Show"} the exact text that is hashed
            </AppText>
          </Pressable>
          {showJson && (
            <AppText style={styles.json} selectable testID="record-canonical">
              {record.data.canonical}
            </AppText>
          )}
        </>
      )}
    </Panel>
  );

  const history = parsed ? (
    <RecordView record={parsed} />
  ) : record.isError ? (
    <Panel title="Play record">
      <AppText variant="bodySmall">{recordErrorText(record.error)}</AppText>
      <Button label="Retry" size="sm" variant="secondary" onPress={() => void record.refetch()} />
    </Panel>
  ) : null;

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <View style={styles.header}>
        <Pressable onPress={back} style={styles.back} accessibilityRole="button" accessibilityLabel="Back" testID="voucher-back" hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color={palette.text} />
        </Pressable>
        <AppText variant="title" accessibilityRole="header">
          Voucher {tokenId ? `#${tokenId}` : ""}
        </AppText>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}>
        {(chain.isLoading || record.isLoading) && <ActivityIndicator color={palette.gold} />}
        {chain.isError && (
          <Panel title="On-chain voucher">
            <AppText variant="bodySmall">The chain couldn't be read through the demo server.</AppText>
            <Button label="Retry" size="sm" variant="secondary" onPress={() => void chain.refetch()} />
          </Panel>
        )}
        {missing && (
          <Panel title="Not found" testID="voucher-missing">
            <AppText variant="body">There is no voucher with that number.</AppText>
          </Panel>
        )}
        <View style={[styles.columns, isDesktop && styles.columnsWide]}>
          <View style={[styles.column, isDesktop && styles.left]}>
            {token}
            {verification}
          </View>
          {!missing && <View style={[styles.column, isDesktop && styles.right]}>{history}</View>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.s12, padding: spacing.md, width: "100%", maxWidth: 1180, alignSelf: "center" },
  back: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: palette.surface },
  content: { paddingHorizontal: spacing.md, gap: spacing.md, width: "100%", maxWidth: 1180, alignSelf: "center" },
  columns: { gap: spacing.md },
  columnsWide: { flexDirection: "row", alignItems: "flex-start" },
  column: { gap: spacing.md },
  left: { width: 440 },
  right: { flex: 1 },
  panel: {
    gap: spacing.s12,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.hairline,
  },
  art: { alignSelf: "center", width: 240, height: 240, borderRadius: radius.lg, overflow: "hidden" },
  artImage: { width: 240, height: 240 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: spacing.md },
  value: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: palette.text, flex: 1, textAlign: "right" },
  mono: { fontFamily: "monospace", fontSize: 11, color: palette.textDim, ...(Platform.OS === "web" ? ({ wordBreak: "break-all" } as object) : {}) },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  result: { gap: spacing.sm, padding: spacing.s12, borderRadius: radius.md, borderWidth: 1 },
  resultOk: { borderColor: palette.emerald, backgroundColor: "rgba(43,212,143,0.1)" },
  resultBad: { borderColor: palette.danger, backgroundColor: "rgba(229,72,77,0.1)" },
  round: { gap: 2, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.hairline },
  seed: { fontFamily: "monospace", fontSize: 10, color: palette.textFaint },
  json: {
    fontFamily: "monospace",
    fontSize: 11,
    lineHeight: 16,
    color: palette.textDim,
    padding: spacing.s12,
    borderRadius: radius.md,
    backgroundColor: palette.bg,
    ...(Platform.OS === "web" ? ({ wordBreak: "break-all" } as object) : {}),
  },
});
