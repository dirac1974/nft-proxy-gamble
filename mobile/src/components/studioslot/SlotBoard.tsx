import React, { memo, useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Polyline } from "react-native-svg";
import Animated, { Easing, FadeIn, ZoomIn, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import type { HeldPrize, LineWin, SlotGame } from "@/services/slotGameEngine";
import type { SlotSummary } from "@/services/slotGames";
import { palette } from "@/theme";
import { PrizeToken, SlotSymbol } from "./SlotArt";

const PASSING = 14; // symbols that fly past before a reel stops
const FIRST_STOP_MS = 620;
const STAGGER_MS = 170;
export const spinTime = (reels: number, fast: boolean) => (FIRST_STOP_MS + STAGGER_MS * (reels - 1)) * (fast ? 0.5 : 1);
const LINE_COLORS = ["#FFD166", "#06D6A0", "#EF476F", "#4CC9F0", "#C77DFF", "#F9844A"];

export interface Board {
  /** Changes on every spin. */
  id: number;
  grid: string[][];
  wins: LineWin[];
  held: HeldPrize[] | null;
}

interface Props {
  slot: Pick<SlotSummary, "id" | "art" | "palette" | "names">;
  game: SlotGame;
  board: Board;
  cell: number;
  fast: boolean;
  still: boolean;
}

export function SlotBoard({ slot, game, board, cell, fast, still }: Props) {
  const cols = game.reels.length;
  const hits = useMemo(() => new Set(board.wins.flatMap((w) => w.cells.map(([reel, row]) => `${reel}:${row}`))), [board.wins]);
  const at = (reel: number, row: number) => `${reel * cell + cell / 2},${row * cell + cell / 2}`;
  const jackpots = new Set(game.hold?.prizes.filter((p) => p.jackpot).map((p) => p.symbol));
  return (
    <View style={[styles.board, { width: cell * cols, height: cell * game.rows }]} testID="studio-board">
      {Array.from({ length: cols }, (_, reel) => (
        <Reel key={reel} slot={slot} game={game} reel={reel} id={board.id} symbols={board.grid.map((r) => r[reel]!)} cell={cell} fast={fast} still={still} dim={hits.size > 0 || board.held !== null} hits={hits} />
      ))}
      {board.wins.length > 0 ? (
        <Animated.View entering={still ? undefined : FadeIn.duration(180)} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width={cell * cols} height={cell * game.rows}>
            {board.wins.map((w, i) => (
              <Polyline key={w.line} points={w.cells.map(([reel, row]) => at(reel, row)).join(" ")} fill="none" stroke={LINE_COLORS[i % LINE_COLORS.length]} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" opacity={0.85} />
            ))}
          </Svg>
        </Animated.View>
      ) : null}
      {board.held?.map((p) => (
        <Animated.View key={`${p.row}:${p.reel}`} entering={still ? undefined : ZoomIn.duration(220)} style={[styles.held, { width: cell, height: cell, left: p.reel * cell, top: p.row * cell }]}>
          <PrizeToken slot={slot} symbol={p.symbol} win={p.win} jackpot={jackpots.has(p.symbol)} size={cell * 0.92} />
        </Animated.View>
      ))}
    </View>
  );
}

interface ReelProps extends Omit<Props, "board"> {
  reel: number;
  id: number;
  symbols: string[];
  dim: boolean;
  hits: Set<string>;
}

const Reel = memo(function Reel({ slot, game, reel, id, symbols, cell, fast, still, dim, hits }: ReelProps) {
  const shown = useRef(symbols);
  const y = useSharedValue(0);
  const rows = symbols.length;
  // Top to bottom: where it stops, what flies past, what was showing. It starts scrolled to the bottom and runs down.
  const strip = useMemo(() => {
    const s = game.reels[reel]!.symbols;
    const from = (id * 7 + reel * 11) % s.length;
    return [...symbols, ...Array.from({ length: PASSING }, (_, i) => s[(from + i) % s.length]!), ...shown.current];
    // The symbols only change together with id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const first = useRef(id);
  useEffect(() => {
    shown.current = symbols;
    if (still || id === first.current) {
      y.value = 0;
      return;
    }
    y.value = -(PASSING + rows) * cell;
    y.value = withTiming(0, { duration: (FIRST_STOP_MS + STAGGER_MS * reel) * (fast ? 0.5 : 1), easing: Easing.out(Easing.cubic) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <View style={[styles.reel, { width: cell, height: cell * rows }]}>
      <Animated.View style={move}>
        {strip.map((s, i) => (
          <View key={i} style={[styles.cell, { width: cell, height: cell }, dim && i < rows && !hits.has(`${reel}:${i}`) && styles.dim]}>
            <SlotSymbol slot={slot} symbol={s} size={cell * 0.86} />
          </View>
        ))}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  board: { flexDirection: "row", overflow: "hidden" },
  reel: { overflow: "hidden", borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: palette.hairlineStrong },
  cell: { alignItems: "center", justifyContent: "center" },
  dim: { opacity: 0.32 },
  held: { position: "absolute", alignItems: "center", justifyContent: "center" },
});
