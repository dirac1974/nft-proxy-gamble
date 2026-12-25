import React from "react";
import { StyleSheet, View } from "react-native";
import { fonts, palette, radius, spacing } from "@/theme";
import { AppText, Sheet } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import { payFor, percent, returnOf, stakeOf, swings, tableName } from "@/services/videoPoker/bets";
import { TIMES, TIMES_ONE_IN, gameOf, modeOf, tableOf, type Play } from "@/services/videoPoker/engine";
import { RETURNS } from "@/services/videoPoker/returns";
import { cab } from "./cabinet";

const HOW: Record<Play["mode"], string> = {
  hands: "Tap the cards to keep, then draw. Every hand keeps the same cards and draws from its own copy of the rest of the pack.",
  reel: "Tap the reels to keep. A kept card fills its whole reel. The open places are dealt from the cards that are left, so no card can come twice, and every line across the reels is a hand.",
  times: `The sixth coin of each hand pays for the multiplier. 1 deal in ${TIMES_ONE_IN} has one: ${TIMES.map((t) => `${t.times}× (${t.weight}%)`).join(", ")}. It counts for every hand of that deal.`,
  carry: "Five coins count for wins and five pay for the multipliers. Each winning hand leaves a multiplier for the next hand in the same place. It is used on the next deal, win or lose. Multipliers wait for you if you leave, for each game, number of hands and coin value.",
};

/** The rules and every price of the bet in play. */
export function PaysSheet({ visible, onClose, bet }: { visible: boolean; onClose: () => void; bet: Play }) {
  const game = gameOf(bet.game)!, table = tableOf(game, bet.table)!, mode = modeOf(bet.mode)!;
  const all = mode.extra === 0;
  const coins = all ? [1, 2, 3, 4, 5] : [5];
  const carry = bet.mode === "carry" ? game.carry : null;
  const nth = bet.lines === 3 ? 0 : bet.lines === 5 ? 1 : 2;
  return (
    <Sheet visible={visible} onClose={onClose} title={game.name} subtitle={`${mode.name} · ${bet.lines} ${bet.mode === "reel" ? "lines" : bet.lines === 1 ? "hand" : "hands"} · pay table ${tableName(table.id)}`} testID="paytable-sheet">
      <AppText variant="bodySmall">{HOW[bet.mode]}</AppText>
      {game.deuces || game.deck > 52 ? (
        <AppText variant="bodySmall">{[game.deuces ? "Every 2 is wild" : null, game.deck > 52 ? `${game.deck - 52 === 1 ? "The joker is" : "Both jokers are"} wild` : null].filter(Boolean).join(". ")}: it counts as whatever card helps most.</AppText>
      ) : null}
      <View style={styles.table}>
        <View style={[styles.row, styles.headRow]}>
          <AppText style={[styles.hand, styles.head]}>Hand</AppText>
          {coins.map((c) => <AppText key={c} style={[styles.cell, styles.head, c === bet.coins && styles.active]}>{c}</AppText>)}
          {carry ? <AppText style={[styles.cell, styles.head]}>Leaves</AppText> : null}
        </View>
        {game.rows.map((r, i) => (
          <View key={r.code} style={[styles.row, i % 2 === 1 && styles.zebra]} accessible accessibilityLabel={`${r.label}: ${r.help}. Pays ${formatCoins(payFor(game, table, i, bet.coins, bet.coinValue))} at ${bet.coins} coins`}>
            <View style={styles.hand}>
              <AppText style={styles.label}>{r.label}</AppText>
              <AppText variant="caption">{r.help}</AppText>
            </View>
            {coins.map((c) => <AppText key={c} style={[styles.cell, styles.pay, c === bet.coins && styles.active]}>{formatCoins(payFor(game, table, i, c, bet.coinValue))}</AppText>)}
            {carry ? <AppText style={[styles.cell, styles.pay, { color: palette.goldLight }]}>{`${typeof carry[i] === "number" ? carry[i] : (carry[i] as readonly number[])[nth]}×`}</AppText> : null}
          </View>
        ))}
      </View>
      <View style={styles.facts}>
        <Fact k="Pays back with perfect play" v={percent(returnOf(game.id, table.id, bet))} />
        {all && bet.coins < 5 ? <Fact k="With five coins a hand" v={percent(returnOf(game.id, table.id, { ...bet, coins: 5 }))} /> : null}
        <Fact k="Hands that win something" v={`${Math.round(RETURNS[game.id]![table.id]!.hit * 100)} in 100`} />
        <Fact k="Swings" v={swings(game.id, table.id)} />
        <Fact k="This bet" v={`${formatCoins(stakeOf(bet))} coins`} />
      </View>
      <AppText variant="caption">Pays are in coins at a coin value of {bet.coinValue} and include your bet. The return is worked out from this pay table and assumes the best cards are kept every time; most players get less. The house can change the pay table between hands, and this page always shows the one in use.</AppText>
    </Sheet>
  );
}

const Fact = ({ k, v }: { k: string; v: string }) => (
  <View style={styles.fact}>
    <AppText variant="bodySmall" style={styles.flex}>{k}</AppText>
    <AppText variant="bodyStrong">{v}</AppText>
  </View>
);

const styles = StyleSheet.create({
  flex: { flex: 1 },
  table: { borderRadius: radius.md, borderWidth: 1, borderColor: cab.rule, backgroundColor: cab.panel, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "stretch" },
  headRow: { borderBottomWidth: 1, borderBottomColor: cab.rule },
  zebra: { backgroundColor: "rgba(255,255,255,0.04)" },
  hand: { flex: 2.6, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  label: { fontFamily: fonts.heavy, fontSize: 13, color: cab.yellow },
  head: { fontFamily: fonts.bold, fontSize: 11, color: palette.text },
  cell: { flex: 1, textAlign: "right", paddingRight: spacing.xs, paddingVertical: spacing.xs },
  active: { backgroundColor: cab.red, color: palette.text },
  pay: { fontFamily: fonts.bold, fontSize: 12, color: cab.yellow, fontVariant: ["tabular-nums"], paddingTop: spacing.sm },
  facts: { gap: spacing.xs },
  fact: { flexDirection: "row", gap: spacing.sm },
});
