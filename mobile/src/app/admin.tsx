import React, { useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fonts, palette, radius, spacing } from "@/theme";
import { AppText, EmptyState, Screen, Surface, Toast, haptic, type ToastTone } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import { adminApi, type PokerChange, type PokerChoice } from "@/services/api";
import { percent, returnOf, swings, tableName } from "@/services/videoPoker/bets";
import { GAMES, type PokerGame, type PokerTable } from "@/services/videoPoker/catalogue";
import { gameOf, tableOf } from "@/services/videoPoker/engine";
import { RETURNS } from "@/services/videoPoker/returns";
import { useUiStore } from "@/stores/uiStore";
import { useWalletStore } from "@/stores/walletStore";

// The operator's page: which published pay table each video poker game uses, and so what it returns. The server checks
// the administrator flag on every call and records every change; this page only asks.

/** A usual pace at a machine. */
const HANDS_AN_HOUR = 500;
const TARGETS = [1, 0.995, 0.99, 0.98, 0.97, 0.96, 0.95, 0.94];

const best = (g: PokerGame, target: number): PokerTable => {
  const sorted = [...g.tables].sort((a, b) => RETURNS[g.id]![b.id]!.rtp - RETURNS[g.id]![a.id]!.rtp);
  return sorted.find((t) => RETURNS[g.id]![t.id]!.rtp <= target + 1e-9) ?? sorted.at(-1)!;
};
const plain = { mode: "hands", lines: 1, coins: 5 } as const;
const carryTop = (g: PokerGame, t: string): number | null => (g.carry ? Math.max(...RETURNS[g.id]![t]!.carry!) : null);
/** The highest return a player can get from this table in any way of playing. */
const topReturn = (g: PokerGame, t: string): number => Math.max(returnOf(g.id, t, { mode: "times", lines: 1, coins: 5 }), carryTop(g, t) ?? 0);

export default function AdminScreen() {
  const qc = useQueryClient();
  const signedIn = useWalletStore((s) => s.isAuthenticated);
  const address = useWalletStore((s) => s.address);
  const askConfirm = useUiStore((s) => s.askConfirm);
  const [open, setOpen] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  const key = ["admin-poker", address];
  const { data, error, isPending } = useQuery({ queryKey: key, queryFn: adminApi.poker, enabled: signedIn, retry: false, staleTime: 0 });

  const change = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; said: string }) => run(),
    onSuccess: (_r, { said }) => { haptic("success"); setToast({ message: said, tone: "success" }); },
    onError: (e) => { haptic("error"); setToast({ message: e instanceof Error ? e.message : "That did not work.", tone: "danger" }); },
    onSettled: () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["poker-tables"] }); },
  });

  const now = (g: PokerGame): PokerChoice => data?.games[g.id] ?? { table: g.start, open: true };
  const setTable = (g: PokerGame, t: PokerTable) => {
    const from = tableOf(g, now(g).table)!;
    const top = topReturn(g, t.id);
    askConfirm({
      title: `Change ${g.name}?`,
      body: `${tableName(from.id)} (${percent(returnOf(g.id, from.id, plain))}) becomes ${tableName(t.id)} (${percent(returnOf(g.id, t.id, plain))}). It holds from the next deal. Hands already dealt finish under the old table.${top > 1 ? ` With perfect play, some ways of playing return ${percent(top)}, more than is bet.` : ""}`,
      confirmLabel: "Change it",
      onConfirm: () => change.mutate({ run: () => adminApi.setPoker(g.id, { table: t.id }), said: `${g.name} now uses ${tableName(t.id)}.` }),
    });
  };
  const setAll = (target: number) => {
    const moves = GAMES.filter((g) => best(g, target).id !== now(g).table).length;
    if (!moves) return setToast({ message: "Every game already uses that table.", tone: "info" });
    askConfirm({
      title: `Set every game to ${percent(target, 1)} or less?`,
      body: `Each game gets its best pay table that returns no more than ${percent(target, 1)} with perfect play. A game with none that low gets its lowest. ${moves} of ${GAMES.length} games change.`,
      confirmLabel: `Change ${moves} games`,
      onConfirm: () => change.mutate({ run: () => adminApi.setPokerReturn(target), said: `${moves} games changed.` }),
    });
  };

  const header = (
    <View style={styles.header}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={styles.back} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} testID="admin-back">
        <Ionicons name="chevron-back" size={22} color={palette.text} />
      </Pressable>
      <View style={styles.flex}>
        <AppText variant="heading2">Video poker pay tables</AppText>
        <AppText variant="caption">Operator settings</AppText>
      </View>
    </View>
  );

  if (!signedIn || error) {
    const refused = !signedIn || (error as { status?: number } | null)?.status === 403;
    return (
      <Screen header={header} maxWidth={960}>
        <EmptyState icon={refused ? "lock-closed-outline" : "cloud-offline-outline"} title={refused ? "Operators only" : "Can't load the settings"} body={!signedIn ? "Sign in with an operator's account." : refused ? "This account is not an operator." : "Check your connection and open this page again."} testID="admin-locked" />
      </Screen>
    );
  }

  const running = GAMES.filter((g) => now(g).open);
  const mean = running.length ? running.reduce((a, g) => a + returnOf(g.id, now(g).table, plain), 0) / running.length : 0;

  return (
    <Screen header={header} scroll maxWidth={960} contentStyle={styles.content} testID="admin" overlay={<Toast message={toast?.message ?? null} tone={toast?.tone ?? "info"} onHide={() => setToast(null)} />}>
      <Surface style={styles.card}>
        <AppText variant="heading3">Set every game by return</AppText>
        <AppText variant="bodySmall">Picks from the pay tables on offer. It never makes up a new one.</AppText>
        <View style={styles.chips}>
          {TARGETS.map((t) => (
            <Pressable key={t} onPress={() => setAll(t)} disabled={isPending || change.isPending} style={({ pressed }) => [styles.chip, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Set every game to ${percent(t, 1)} or less`} testID={`admin-target-${t * 1000}`}>
              <AppText style={styles.chipText}>{`≤ ${percent(t, 1)}`}</AppText>
            </Pressable>
          ))}
        </View>
        <AppText variant="caption" testID="admin-summary">{isPending ? "Loading…" : `${running.length} of ${GAMES.length} games open · average return ${percent(mean)}`}</AppText>
      </Surface>

      {GAMES.map((g) => {
        const c = now(g);
        return <GameCard key={g.id} game={g} choice={c} busy={isPending || change.isPending} open={open === g.id} onOpen={() => { haptic("select"); setOpen(open === g.id ? null : g.id); }} onTable={(t) => setTable(g, t)}
          onSwitch={(on) => change.mutate({ run: () => adminApi.setPoker(g.id, { open: on }), said: `${g.name} is ${on ? "open" : "closed"}.` })} />;
      })}

      <AppText variant="overline">Changes</AppText>
      <Surface style={styles.card} testID="admin-history">
        {data?.history.length ? data.history.map((h, i) => <Change key={i} h={h} />) : <AppText variant="bodySmall">No changes yet.</AppText>}
      </Surface>
      <AppText variant="caption">Returns are exact, worked out from each pay table with perfect play at five coins a hand. Most players keep the wrong cards now and then, so a game keeps more than this shows. The pay tables are ones published for real machines.</AppText>
    </Screen>
  );
}

function GameCard({ game, choice, busy, open, onOpen, onTable, onSwitch }: { game: PokerGame; choice: PokerChoice; busy: boolean; open: boolean; onOpen: () => void; onTable: (t: PokerTable) => void; onSwitch: (on: boolean) => void }) {
  const table = tableOf(game, choice.table)!;
  const top = topReturn(game, table.id);
  return (
    <Surface style={choice.open ? styles.card : { ...styles.card, ...styles.closed }} testID={`admin-game-${game.id}`}>
      <View style={styles.row}>
        <Pressable onPress={onOpen} style={[styles.flex, styles.row]} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${game.name}, pay table ${tableName(table.id)}, returns ${percent(returnOf(game.id, table.id, plain))}`} testID={`admin-open-${game.id}`}>
          <Ionicons name={open ? "chevron-down" : "chevron-forward"} size={18} color={palette.gold} />
          <View style={styles.flex}>
            <AppText variant="bodyStrong">{game.name}</AppText>
            <AppText variant="caption">{tableName(table.id)} · {game.tables.length} {game.tables.length === 1 ? "table" : "tables"} on offer</AppText>
            {top > 1 ? <AppText variant="caption" style={{ color: palette.warn }}>{`Up to ${percent(top)}${returnOf(game.id, table.id, plain) > 1 ? "" : (carryTop(game, table.id) ?? 0) === top ? " in Carry X" : " in Lucky Times"}`}</AppText> : null}
          </View>
          <AppText style={styles.big}>{percent(returnOf(game.id, table.id, plain))}</AppText>
        </Pressable>
        <Switch value={choice.open} disabled={busy} onValueChange={onSwitch} trackColor={{ false: palette.surfaceHi, true: palette.goldDeep }} ios_backgroundColor={palette.surfaceHi} {...({ activeThumbColor: palette.gold } as object)} accessibilityLabel={`${game.name} open to players`} testID={`admin-switch-${game.id}`} />
      </View>
      {open ? (
        <View style={styles.tables} accessibilityRole="radiogroup">
          {game.tables.map((t) => <TableRow key={t.id} game={game} table={t} from={table} on={t.id === table.id} busy={busy} onPick={() => onTable(t)} />)}
        </View>
      ) : null}
    </Surface>
  );
}

/** One pay table: what it returns, what it costs a player an hour, and where it differs from the one in use. */
function TableRow({ game, table, from, on, busy, onPick }: { game: PokerGame; table: PokerTable; from: PokerTable; on: boolean; busy: boolean; onPick: () => void }) {
  const rtp = returnOf(game.id, table.id, plain);
  const kept = (1 - rtp) * 5 * HANDS_AN_HOUR;
  const diff = game.rows.flatMap((r, i) => (table.pays[i] !== from.pays[i] ? [`${r.label} ${from.pays[i]} → ${table.pays[i]}`] : []));
  const carry = game.carry ? RETURNS[game.id]![table.id]!.carry! : null;
  return (
    <Pressable onPress={onPick} disabled={on || busy} style={({ pressed }) => [styles.table, on && styles.tableOn, pressed && styles.pressed]} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }} accessibilityLabel={`${tableName(table.id)}, returns ${percent(rtp)}`} testID={`admin-table-${game.id}-${table.id}`}>
      <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={18} color={on ? palette.gold : palette.textDim} />
      <View style={styles.flex}>
        <View style={styles.row}>
          <AppText variant="bodyStrong" style={styles.flex}>{tableName(table.id)}</AppText>
          <AppText style={[styles.big, rtp > 1 && { color: palette.warn }]}>{percent(rtp)}</AppText>
        </View>
        <AppText variant="caption">{on ? `Pays ${table.pays.join(" · ")}` : diff.length ? diff.join(" · ") : "Same pays"}</AppText>
        <AppText variant="caption">
          {`Lucky Times ${percent(returnOf(game.id, table.id, { mode: "times", lines: 1, coins: 5 }))}`}
          {carry ? ` · Carry X ${percent(Math.min(...carry))} to ${percent(Math.max(...carry))}` : ""}
          {` · ${swings(game.id, table.id)} swings · ${kept >= 0 ? `keeps ${formatCoins(Math.round(kept))}` : `gives ${formatCoins(Math.round(-kept))}`} coins an hour at ${HANDS_AN_HOUR} hands of 5`}
        </AppText>
        {Math.max(rtp, ...(carry ?? [])) > 1 ? <AppText variant="caption" style={{ color: palette.warn }}>With perfect play this returns more than is bet{rtp > 1 ? "" : " in Carry X"}.</AppText> : null}
      </View>
    </Pressable>
  );
}

function Change({ h }: { h: PokerChange }) {
  const name = (c: PokerChoice) => `${tableName(c.table)}${c.open ? "" : " (closed)"}`;
  return (
    <View style={styles.change}>
      <AppText variant="bodySmall" style={styles.flex}>{gameOf(h.game)?.name ?? h.game}: {h.from.table === h.to.table ? (h.to.open ? "opened" : "closed") : `${name(h.from)} → ${name(h.to)}`}</AppText>
      <AppText variant="caption">{new Date(h.at).toLocaleString()} · {h.by.slice(0, 6)}…{h.by.slice(-4)}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: palette.surface, alignItems: "center", justifyContent: "center" },
  content: { gap: spacing.s12, paddingBottom: spacing.xl },
  card: { gap: spacing.sm, padding: spacing.s12 },
  closed: { opacity: 0.65 },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { paddingHorizontal: spacing.s12, height: 38, justifyContent: "center", borderRadius: radius.md, borderWidth: 1, borderColor: palette.goldDeep, backgroundColor: palette.surfaceHi },
  chipText: { fontFamily: fonts.bold, fontSize: 14, color: palette.gold },
  pressed: { opacity: 0.75 },
  big: { fontFamily: fonts.heavy, fontSize: 16, color: palette.text, fontVariant: ["tabular-nums"] },
  tables: { gap: spacing.xs },
  table: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", padding: spacing.sm, borderRadius: radius.sm, borderWidth: 1, borderColor: palette.hairline },
  tableOn: { borderColor: palette.gold, backgroundColor: "rgba(233,196,106,0.08)" },
  change: { gap: 2, paddingVertical: spacing.xs },
});
