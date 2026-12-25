import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { spacing } from "@/theme";
import { CabinetButton } from "./CabinetButton";

interface ControlDeckProps {
  coins: number;
  coinValue: number;
  stake: number;
  mode: "deal" | "draw";
  busy: boolean;
  /** The bet cannot change during a hand. */
  locked: boolean;
  /** The feature needs all five coins. */
  fixedCoins: boolean;
  heldCount: number;
  lines: number;
  lineWord: string;
  onLines: () => void;
  onCoinValue: () => void;
  onBetOne: () => void;
  onBetMax: () => void;
  onPrimary: () => void;
}

// Cabinet button deck: HANDS · COIN · BET ONE · BET MAX · DEAL/DRAW.
export function ControlDeck({ coins, coinValue, stake, mode, busy, locked, fixedCoins, heldCount, lines, lineWord, onLines, onCoinValue, onBetOne, onBetMax, onPrimary }: ControlDeckProps) {
  const draw = mode === "draw";
  const off = locked || busy;
  const small = useWindowDimensions().width < 380 ? 10.5 : 12;
  return (
    <View style={styles.row}>
      <CabinetButton label={`${lineWord}\n${lines}`} onPress={onLines} tone="blue" disabled={off} fontSize={small} haptic="select" style={styles.side} testID="line-count" accessibilityLabel={`${lines} ${lineWord.toLowerCase()}. Change the number`} />
      <CabinetButton label={`Coin\n${coinValue}`} onPress={onCoinValue} tone="blue" disabled={off} fontSize={small} haptic="select" style={styles.side} testID="coin-value" accessibilityLabel={`Coin value ${coinValue}. Change it`} />
      <CabinetButton label={"Bet\none"} onPress={onBetOne} tone="red" disabled={off || fixedCoins} fontSize={small} haptic="select" style={styles.side} testID="bet-one" accessibilityLabel={`Bet one. Now ${coins} coins a hand`} />
      <CabinetButton label={"Bet\nmax"} onPress={onBetMax} tone="red" disabled={off || fixedCoins} fontSize={small} haptic="medium" style={styles.side} testID="bet-max" accessibilityLabel="Bet max: five coins a hand, and deal" />
      <CabinetButton
        label={draw ? "Draw" : "Deal"}
        onPress={onPrimary}
        tone="yellow"
        loading={busy}
        haptic="medium"
        fontSize={20}
        style={styles.main}
        testID={draw ? "draw-button" : "deal-button"}
        accessibilityLabel={draw ? `Draw, holding ${heldCount} cards` : `Deal, betting ${stake} coins`}
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", gap: spacing.xs }, side: { flex: 1 }, main: { flex: 1.7 } });
