import React, { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { fonts, palette } from "@/theme";
import { AppText, CARD_RATIO, CardFace } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import { decodeCard } from "@/services/cards";
import { cab } from "./cabinet";

// The other hands of a multi-hand game, fitted into whatever room is left: two big ones or ninety-nine small ones.

const GAP = 6;
/** Between hands side by side, so that five cards read as one hand. */
const apart = (n: number, width: number) => (n > 20 ? 3 : width < 420 ? 8 : 18);
/** Below this width a card shows only its rank, in a colour per suit. */
const PICTURED = 26;

/** Columns and card width that make n hands as large as possible in this space. */
export function fitHands(n: number, width: number, height: number, badge: boolean): { cols: number; card: number } {
  const across = badge ? 6 : 5;
  let best = { cols: 1, card: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const gap = n > 20 ? 3 : GAP;
    const card = Math.min((width - apart(n, width) * (cols - 1)) / cols / across - 1, (height - gap * (rows - 1)) / rows / CARD_RATIO, 96);
    if (card > best.card + 0.01) best = { cols, card };
  }
  // Never larger than what fits, also in the first moment before the room is known.
  return { cols: best.cols, card: Math.max(4, Math.floor(best.card * 10) / 10) };
}

const TINY_INK = { clubs: "#0B7A3B", diamonds: "#1746C9", hearts: "#C2283B", spades: "#14151A" } as const;

const Tiny = memo(function Tiny({ card, width, lit }: { card: number | null; width: number; lit: boolean }) {
  const height = width * CARD_RATIO;
  const c = card === null ? null : decodeCard(card);
  return (
    <View style={[styles.tiny, { width, height, borderRadius: Math.min(3, width * 0.12) }, card === null && styles.tinyBack, lit && styles.tinyLit]}>
      {c ? (
        <AppText allowFontScaling={false} style={[styles.tinyRank, { color: TINY_INK[c.suitName], fontSize: width * (c.rank === "10" ? 0.66 : 0.82), lineHeight: height * 0.92 }]}>
          {c.rank === "Joker" ? "★" : c.rank}
        </AppText>
      ) : null}
    </View>
  );
});

export interface MiniHand {
  /** Null: face down. */
  cards: readonly (number | null)[];
  /** Positions of the winning cards. */
  lit?: readonly number[];
  label?: string;
  win?: number;
  times: number;
  /** The multiplier is for the next deal, not this one. */
  forNext?: boolean;
}

const Hand = memo(function Hand({ hand, card, badge, index }: { hand: MiniHand; card: number; badge: boolean; index: number }) {
  const won = !!hand.win;
  const text = Math.max(8, Math.min(14, card * 0.3));
  return (
    <View style={[styles.hand, badge && { paddingLeft: card }, won && card >= 14 && styles.handWon]} testID={`mini-hand-${index}`} accessible accessibilityLabel={`Hand ${index}${hand.label ? `: ${hand.label}${won ? `, pays ${hand.win}` : ""}` : ""}${hand.times > 1 ? `, ${hand.times} times${hand.forNext ? " next" : ""}` : ""}`}>
      {badge && hand.times > 1 ? (
        <View style={[styles.badge, { width: card - 1, height: card * CARD_RATIO }, hand.forNext ? styles.badgeNext : styles.badgeNow]}>
          {hand.forNext && card >= PICTURED ? <AppText style={[styles.badgeSmall, { fontSize: Math.max(7, card * 0.22) }]}>NEXT</AppText> : null}
          <AppText allowFontScaling={false} numberOfLines={1} style={[styles.badgeText, { fontSize: card * (hand.times > 9 ? 0.42 : 0.5), lineHeight: card * 0.62 }]}>{hand.times}×</AppText>
        </View>
      ) : null}
      {hand.cards.map((c, i) => {
        const lit = !!hand.lit?.includes(i);
        return card >= PICTURED ? <CardFace key={i} card={c} width={card} lit={lit} dim={won && !lit} /> : <Tiny key={i} card={c} width={card} lit={lit} />;
      })}
      {won && card >= 24 ? (
        <View style={[styles.plate, { left: badge ? card : 0 }]} pointerEvents="none">
          <AppText numberOfLines={1} style={[styles.plateText, { fontSize: text, lineHeight: text * 1.35 }]}>
            {`${hand.label}  ${formatCoins(hand.win!)}`}
          </AppText>
        </View>
      ) : null}
    </View>
  );
});

export function MiniHands({ hands, width, height, badge }: { hands: readonly MiniHand[]; width: number; height: number; badge: boolean }) {
  const { cols, card } = useMemo(() => fitHands(hands.length, width, height, badge), [hands.length, width, height, badge]);
  const gap = hands.length > 20 ? 3 : GAP;
  const across = (card + 1) * (badge ? 6 : 5);
  const columnGap = apart(hands.length, width);
  return (
    <View style={[styles.grid, { rowGap: gap, columnGap, width: cols * across + (cols - 1) * columnGap + 1 }]} testID="mini-hands">
      {hands.map((h, i) => (
        // The main hand is number 1, so these start at 2.
        <Hand key={i} hand={h} card={card} badge={badge} index={i + 2} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignSelf: "center" },
  hand: { flexDirection: "row", gap: 1 },
  handWon: { shadowColor: palette.gold, shadowOpacity: 0.8, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  tiny: { backgroundColor: palette.ivory, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  tinyBack: { backgroundColor: "#6E1423", borderWidth: 1, borderColor: "rgba(233,196,106,0.55)" },
  tinyLit: { backgroundColor: "#FFE68A" },
  tinyRank: { fontFamily: fonts.heavy, includeFontPadding: false, letterSpacing: -0.5 },
  badge: { position: "absolute", left: 0, top: 0, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  badgeNow: { backgroundColor: cab.yellow },
  badgeNext: { backgroundColor: "#7A2BD6" },
  badgeText: { fontFamily: fonts.heavy, color: cab.white, includeFontPadding: false, textShadowColor: "rgba(0,0,0,0.55)", textShadowRadius: 2 },
  badgeSmall: { fontFamily: fonts.heavy, color: cab.white, letterSpacing: 0.5, lineHeight: 10 },
  plate: { position: "absolute", right: 0, bottom: 0, backgroundColor: "rgba(4,8,46,0.88)", alignItems: "center", borderRadius: 3 },
  plateText: { fontFamily: fonts.heavy, color: cab.yellow, letterSpacing: 0.4 },
});
