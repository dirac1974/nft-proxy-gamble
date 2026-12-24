import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Polyline } from "react-native-svg";
import Animated, { Easing, FadeIn, ZoomIn, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from "react-native-reanimated";
import { AppText } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import type { HeldPrize, LineWin, SlotGame } from "@/services/slotGameEngine";
import type { SlotSummary } from "@/services/slotGames";
import { fonts, palette, radius } from "@/theme";
import { MovingSymbol, PrizeToken, SlotSymbol } from "./SlotArt";
import { TideLayer, type TideState } from "./TideLayer";
import { FEEL, type SpinPlan } from "./timing";

const LINE_COLORS = ["#FFD166", "#06D6A0", "#EF476F", "#4CC9F0", "#C77DFF", "#F9844A"];
/** All wins together first, then one line after another. */
const ALL_MS = 1500;
const EACH_MS = 1700;
/** How far the reels lift, in symbols, before they run. */
const LIFT = 0.14;
export const FRAME = 5; // border and padding around the cells

export interface Board {
  /** Changes on every spin. */
  id: number;
  grid: string[][];
  plan: SpinPlan;
  wins: LineWin[];
  held: HeldPrize[] | null;
  tide: TideState | null;
  /** A symbol to celebrate: it has just started a feature. */
  lit: string | null;
  /** Show where the reels stop at once. */
  snap: boolean;
}

interface Props {
  slot: Pick<SlotSummary, "id" | "art" | "palette" | "names" | "anim">;
  game: SlotGame;
  board: Board;
  cell: number;
  still: boolean;
  /** Spin was pressed and the round is on its way. */
  arming: boolean;
  frame: string;
  background: string;
}

export function SlotBoard({ slot, game, board, cell, still, arming, frame, background }: Props) {
  const cols = game.reels.length;
  const { wins } = board;
  const [focus, setFocus] = useState(-1);
  useEffect(() => {
    setFocus(-1);
    if (wins.length < 2 || still) return;
    let i = -1;
    let timer = setTimeout(function next() {
      i = (i + 1) % wins.length;
      setFocus(i);
      timer = setTimeout(next, EACH_MS);
    }, ALL_MS);
    return () => clearTimeout(timer);
  }, [wins, still]);
  const shown = focus >= 0 && wins[focus] ? [wins[focus]] : wins;
  const lit = useMemo(() => {
    const cells = new Map<string, [number, number]>();
    for (const w of shown) for (const c of w.cells) cells.set(c.join(":"), c);
    if (board.lit) board.grid.forEach((line, row) => line.forEach((s, reel) => s === board.lit && cells.set(`${reel}:${row}`, [reel, row])));
    return cells;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wins, focus, board.lit, board.grid]);
  const at = (reel: number, row: number) => `${reel * cell + cell / 2},${row * cell + cell / 2}`;
  const jackpots = new Set(game.hold?.prizes.filter((p) => p.jackpot).map((p) => p.symbol));
  const special = useMemo(() => new Set([game.wild, ...game.features.map((k) => game[k]?.symbol)].filter(Boolean) as string[]), [game]);
  const one = shown.length === 1 ? shown[0]! : null;
  return (
    <View style={{ width: cell * cols + FRAME * 2, height: cell * game.rows + FRAME * 2 }}>
      <View style={[styles.frame, { borderColor: frame, backgroundColor: background }]}>
        <View style={[styles.board, { width: cell * cols, height: cell * game.rows }]} testID="studio-board">
          {Array.from({ length: cols }, (_, reel) => (
            <Reel key={reel} slot={slot} game={game} reel={reel} id={board.id} symbols={board.grid.map((r) => r[reel]!)} stopAt={board.plan.stops[reel]!} snap={board.snap} arming={arming} cell={cell} still={still} special={special} dim={board.tide ? "drowned" : lit.size > 0 || board.held ? "dim" : null} />
          ))}
          {board.plan.tense.map((t, reel) => (t && !board.snap ? <Tension key={`${board.id}:${reel}`} from={board.plan.stops[reel - 1]!} to={board.plan.stops[reel]!} left={reel * cell} width={cell} color={frame} /> : null))}
          {wins.length > 0 ? (
            <Animated.View key={focus} entering={still ? undefined : FadeIn.duration(160)} style={StyleSheet.absoluteFill} pointerEvents="none">
              <Svg width={cell * cols} height={cell * game.rows}>
                {shown.map((w) => (
                  <Polyline key={w.line} points={w.cells.map(([reel, row]) => at(reel, row)).join(" ")} fill="none" stroke={LINE_COLORS[wins.indexOf(w) % LINE_COLORS.length]} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" opacity={0.85} />
                ))}
              </Svg>
            </Animated.View>
          ) : null}
          {[...lit].map(([key, [reel, row]]) => (
            <Winner key={`${board.id}:${key}`} slot={slot} symbol={board.grid[row]![reel]!} cell={cell} left={reel * cell} top={row * cell} still={still} color={frame} />
          ))}
          {one ? (
            <Animated.View key={`tag${one.line}`} entering={still ? undefined : ZoomIn.duration(180)} style={[styles.tag, { left: one.cells[one.cells.length - 1]![0] * cell, top: (one.cells[one.cells.length - 1]![1] + 1) * cell - 22, width: cell }]} pointerEvents="none">
              <AppText style={styles.tagText}>{formatCoins(one.win)}</AppText>
            </Animated.View>
          ) : null}
          {board.held?.map((p) => (
            <Animated.View key={`${p.row}:${p.reel}`} entering={still ? undefined : ZoomIn.springify().damping(11)} style={[styles.cell, styles.over, { width: cell, height: cell, left: p.reel * cell, top: p.row * cell }]}>
              <PrizeToken slot={slot} symbol={p.symbol} win={p.win} jackpot={jackpots.has(p.symbol)} size={cell * 0.92} />
            </Animated.View>
          ))}
        </View>
      </View>
      {board.tide ? <TideLayer slot={slot} state={board.tide} cell={cell} cols={cols} rows={game.rows} still={still} /> : null}
    </View>
  );
}

/** A symbol that pays or starts something: it moves if the game has a strip for it, and it beats and glows either way. */
function Winner({ slot, symbol, cell, left, top, still, color }: { slot: Props["slot"]; symbol: string; cell: number; left: number; top: number; still: boolean; color: string }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!still) t.value = withRepeat(withSequence(withTiming(1, { duration: 320, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 420, easing: Easing.in(Easing.quad) })), -1);
  }, [still, t]);
  const beat = useAnimatedStyle(() => ({ transform: [{ scale: 1 + t.value * 0.09 }] }));
  const glow = useAnimatedStyle(() => ({ opacity: still ? 1 : 0.45 + t.value * 0.55 }));
  const shine = useAnimatedStyle(() => ({ opacity: t.value * 0.9, transform: [{ translateX: (t.value - 0.5) * cell * 1.8 }, { rotate: "20deg" }] }));
  return (
    <View style={[styles.cell, styles.over, { width: cell, height: cell, left, top }]} pointerEvents="none">
      <Animated.View style={[styles.halo, { borderColor: color, borderRadius: cell * 0.16 }, glow]} />
      <Animated.View style={beat}>
        <MovingSymbol slot={slot} symbol={symbol} size={Math.round(cell * 0.88)} still={still} />
        {still ? null : (
          <View style={[StyleSheet.absoluteFill, { overflow: "hidden", borderRadius: cell * 0.14 }]}>
            <Animated.View style={[styles.shine, { left: cell * 0.35, width: cell * 0.16, height: cell * 1.6, top: -cell * 0.35 }, shine]}>
              <LinearGradient colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.75)", "rgba(255,255,255,0)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </Animated.View>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

/** The column that can still complete a feature. */
function Tension({ from, to, left, width, color }: { from: number; to: number; left: number; width: number; color: string }) {
  const on = useSharedValue(0);
  const beat = useSharedValue(0);
  useEffect(() => {
    on.value = withDelay(from, withSequence(withTiming(1, { duration: 120 }), withTiming(1, { duration: Math.max(0, to - from - 220) }), withTiming(0, { duration: 100 })));
    beat.value = withRepeat(withTiming(1, { duration: 180 }), -1, true);
  }, [from, to, on, beat]);
  const style = useAnimatedStyle(() => ({ opacity: on.value * (0.55 + beat.value * 0.45) }));
  return (
    <Animated.View style={[styles.tension, { left, width, borderColor: color }, style]} pointerEvents="none">
      <LinearGradient colors={["rgba(255,226,140,0.42)", "rgba(255,226,140,0.06)", "rgba(255,226,140,0.42)"]} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

interface ReelProps extends Pick<Props, "slot" | "game" | "cell" | "still" | "arming"> {
  reel: number;
  id: number;
  symbols: string[];
  stopAt: number;
  snap: boolean;
  special: Set<string>;
  dim: "dim" | "drowned" | null;
}

const Reel = memo(
  function Reel(props: ReelProps) {
    const { id, symbols, cell, reel } = props;
    const shown = useRef({ id, symbols, was: symbols });
    if (shown.current.id !== id) shown.current = { id, symbols, was: shown.current.symbols };
    return (
      <View style={[styles.reel, { width: cell, height: cell * symbols.length }]} testID={`studio-reel-${reel}`}>
        {/* A new strip for every spin, so that its first frame is already where the spin starts. */}
        <Run key={id} {...props} was={shown.current.was} spins={shown.current.was !== shown.current.symbols} />
        <LinearGradient colors={["rgba(0,0,0,0.38)", "rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(0,0,0,0.38)"]} locations={[0, 0.12, 0.88, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
      </View>
    );
  },
  (a, b) => a.id === b.id && a.snap === b.snap && a.arming === b.arming && a.cell === b.cell && a.still === b.still && a.dim === b.dim && a.slot === b.slot,
);

/** One reel through one spin. Top to bottom: a symbol above the window, where it stops, what flies past, what was showing.
    It starts scrolled to the bottom and runs down. At rest only the window and its two neighbours are kept. */
function Run({ slot, game, reel, id, symbols, was, spins, stopAt, snap, arming, cell, still, special, dim }: ReelProps & { was: string[]; spins: boolean }) {
  const rows = symbols.length;
  const [running, setRunning] = useState(spins && !snap && !still);
  const strip = useMemo(() => {
    const s = game.reels[reel]!.symbols;
    const from = (id * 7 + reel * 11) % s.length;
    return { above: s[(from + s.length - 1) % s.length]!, passing: Array.from({ length: Math.min(46, Math.max(10, Math.round(stopAt / 52))) }, (_, i) => s[(from + i) % s.length]!) };
    // This strip lives for one spin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const y = useSharedValue(running ? -(strip.passing.length + rows) * cell - cell * LIFT : 0);
  const land = useSharedValue(1);
  useEffect(() => {
    if (!running) return;
    if (snap || still) {
      y.value = 0;
      return setRunning(false);
    }
    y.value = withSequence(withTiming(cell * FEEL.overshoot, { duration: stopAt, easing: Easing.bezier(0.16, 0.08, 0.72, 0.86) }), withTiming(0, { duration: FEEL.settle, easing: Easing.out(Easing.quad) }));
    land.value = withDelay(stopAt, withSequence(withTiming(1.16, { duration: 110 }), withTiming(1, { duration: 200 })));
    const timer = setTimeout(() => setRunning(false), stopAt + FEEL.settle + 40);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, still]);
  // Spin was pressed: the reel lifts a little while the round is on its way.
  const armed = useRef(false);
  useEffect(() => {
    if (running || arming === armed.current) return;
    armed.current = arming;
    y.value = withTiming(arming && !still ? -cell * LIFT : 0, { duration: 150, easing: Easing.out(Easing.quad) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arming]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: land.value }] }));
  const list = running ? [strip.above, ...symbols, ...strip.passing, ...was, strip.above] : [strip.above, ...symbols, strip.passing[0]!];
  return (
    <Animated.View style={[{ marginTop: -cell }, move]}>
      {list.map((s, i) => {
        const landed = i >= 1 && i <= rows;
        return (
          <Animated.View key={i} style={[styles.cell, { width: cell, height: cell }, landed && special.has(s) && pop, running && i > rows && i <= rows + strip.passing.length && styles.passing, landed && dim && !running && styles[dim]]}>
            <SlotSymbol slot={slot} symbol={s} size={cell * 0.88} />
          </Animated.View>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, borderWidth: 3, borderRadius: radius.md, padding: 2, overflow: "hidden" },
  board: { flexDirection: "row", overflow: "hidden" },
  reel: { overflow: "hidden", borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: palette.hairlineStrong },
  cell: { alignItems: "center", justifyContent: "center" },
  over: { position: "absolute" },
  passing: { opacity: 0.78 },
  dim: { opacity: 0.3 },
  drowned: { opacity: 0.1 },
  halo: { ...StyleSheet.absoluteFillObject, margin: 1, borderWidth: 3, backgroundColor: "rgba(255,226,140,0.22)" },
  shine: { position: "absolute" },
  tension: { position: "absolute", top: 0, bottom: 0, borderWidth: 3 },
  tag: { position: "absolute", alignItems: "center" },
  tagText: { fontFamily: fonts.heavy, fontSize: 14, lineHeight: 20, color: "#FFFFFF", backgroundColor: "rgba(4,12,22,0.9)", borderRadius: 8, overflow: "hidden", paddingHorizontal: 7 },
});
