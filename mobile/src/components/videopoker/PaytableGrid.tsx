import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { spacing } from "@/theme";
import { AppText } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import { payFor } from "@/services/videoPoker/bets";
import type { PokerGame, PokerTable } from "@/services/videoPoker/catalogue";
import { cab, cabText, cabTiming } from "./cabinet";

interface PaytableGridProps {
  game: PokerGame;
  table: PokerTable;
  coins: number;
  coinValue: number;
  /** One price column per coin count, or only the bet in play. */
  full: boolean;
  /** Side by side, to save height. */
  columns?: number;
  /** How many hands landed on each pay row. */
  hits?: ReadonlyMap<number, number>;
  blink?: boolean;
  onPress?: () => void;
  rowHeight?: number;
  /** Room across, to size the print so that no name or price is cut off. */
  width: number;
}

export const PAYTABLE_MIN_ROW = 15;
export const PAYTABLE_MAX_ROW = 40;
const COINS = [1, 2, 3, 4, 5];

// The pays, always in view: yellow on blue, the bet in play in red, rows that were hit lit up.
export function PaytableGrid({ game, table, coins, coinValue, full, columns = 1, hits, blink = false, onPress, rowHeight = PAYTABLE_MIN_ROW, width }: PaytableGridProps) {
  const rowH = Math.max(PAYTABLE_MIN_ROW, Math.min(PAYTABLE_MAX_ROW, Math.floor(rowHeight)));
  const longest = Math.max(...game.rows.map((r) => r.label.length));
  const font = Math.max(9.5, Math.min(22, rowH * 0.6, width / columns / (longest * 0.6 + (full ? 19 : 8))));
  const sized = { fontSize: font, lineHeight: rowH };
  const cell = { width: font * (full ? 3 : 4) };
  const [on, setOn] = useState(true);
  useEffect(() => {
    setOn(true);
    if (!hits?.size || !blink) return;
    let n = 0;
    const id = setInterval(() => {
      n += 1;
      setOn(n % 2 === 0 || n >= cabTiming.blinkCycles * 2);
      if (n >= cabTiming.blinkCycles * 2) clearInterval(id);
    }, cabTiming.blink);
    return () => clearInterval(id);
  }, [hits, blink]);

  const perColumn = Math.ceil(game.rows.length / columns);
  const row = (i: number) => {
    const r = game.rows[i]!;
    const count = hits?.get(i) ?? 0;
    const lit = count > 0 && on;
    return (
      <View key={r.code} style={[styles.row, { height: rowH }, i % perColumn > 0 && styles.rowRule, lit && styles.rowWin]} testID={count ? "paytable-win-row" : undefined}>
        <AppText numberOfLines={1} style={[styles.hand, sized, lit && styles.inkText]}>
          {r.label.toUpperCase()}
        </AppText>
        {count > 1 ? <AppText style={[styles.count, sized, lit && styles.inkText]}>{`×${count}`}</AppText> : null}
        {(full ? COINS : [coins]).map((c) => (
          <View key={c} style={[styles.cell, cell, { height: rowH }, c === coins && styles.cellActive, lit && styles.cellWin]}>
            <AppText numberOfLines={1} style={[styles.pay, sized, lit && styles.inkText]}>{full ? payFor(game, table, i, c, coinValue) : formatCoins(payFor(game, table, i, c, coinValue))}</AppText>
          </View>
        ))}
      </View>
    );
  };
  return (
    <Pressable onPress={onPress} testID="paytable-button" accessibilityRole="button" accessibilityLabel={`${game.name} pays, betting ${coins} coins. Open the full pay table`} style={styles.frame}>
      {Array.from({ length: columns }, (_, c) => (
        <View key={c} style={[styles.column, c > 0 && styles.columnRule]}>
          {game.rows.slice(c * perColumn, (c + 1) * perColumn).map((_, i) => row(c * perColumn + i))}
        </View>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: { flexDirection: "row", backgroundColor: cab.panel, borderWidth: 1, borderColor: cab.rule, borderRadius: 4, overflow: "hidden" },
  column: { flex: 1 },
  columnRule: { borderLeftWidth: 1, borderLeftColor: cab.rule },
  row: { flexDirection: "row", alignItems: "center" },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: cab.ruleFaint },
  rowWin: { backgroundColor: cab.yellow },
  hand: { ...cabText.pay, flex: 1, letterSpacing: 0, paddingLeft: spacing.xs },
  count: { ...cabText.pay, color: cab.white, paddingHorizontal: 4 },
  cell: { justifyContent: "center", alignItems: "flex-end", paddingRight: 4, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: cab.ruleFaint },
  cellActive: { backgroundColor: cab.red },
  cellWin: { backgroundColor: cab.yellow },
  pay: { ...cabText.pay },
  inkText: { color: cab.yellowInk },
});
