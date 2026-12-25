import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Polyline } from "react-native-svg";
import Animated, { Easing, FadeIn, FadeOut, ZoomIn, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import { AppText } from "@/components/ui";
import { formatCoins } from "@/config/brand";
import type { HeldPrize, LineWin, SlotGame } from "@/services/slotGameEngine";
import type { SlotSummary } from "@/services/slotGames";
import { fonts, palette, radius } from "@/theme";
import { MovingSymbol, PassingSymbol, PrizeToken, SlotSymbol } from "./SlotArt";
import { TideLayer, type TideState } from "./TideLayer";
import { FEEL, ROLL, reelRun, showMs, type SpinPlan } from "./timing";

const LINE_COLORS = ["#FFD166", "#06D6A0", "#EF476F", "#4CC9F0", "#C77DFF", "#F9844A"];
/** A line is drawn from left to right in this time, and its symbols start one after another along it. */
const DRAW_MS = 320;
const LAG_MS = 60;
export const FRAME = 5; // border and padding around the cells

export interface Board {
  /** Changes on every spin. */
  id: number;
  grid: string[][];
  plan: SpinPlan;
  wins: LineWin[];
  held: HeldPrize[] | null;
  /** A respin: the open cells run until their reel is among the `stopped` ones. */
  respin?: { turn: number; stopped: number } | null;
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
  const loop = showMs(slot.anim, [...wins.map((w) => w.cells.map(([reel, row]) => board.grid[row]![reel]!)).flat(), ...(board.lit ? [board.lit] : [])]);
  useEffect(() => {
    setFocus(-1);
    // All wins together first, then one line after another. Each is shown for as long as its symbols move.
    if (wins.length < 2 || still) return;
    let i = -1;
    let timer = setTimeout(function next() {
      i = (i + 1) % wins.length;
      setFocus(i);
      timer = setTimeout(next, loop + 100);
    }, loop + 100);
    return () => clearTimeout(timer);
  }, [wins, still, loop]);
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
            <Reel key={reel} slot={slot} game={game} reel={reel} id={board.id} symbols={board.grid.map((r) => r[reel]!)} stopAt={board.plan.stops[reel]!} tenseFrom={board.plan.tense[reel] ? board.plan.stops[reel - 1]! : null} snap={board.snap} arming={arming} cell={cell} still={still} special={special} dim={board.tide || board.held ? "drowned" : lit.size > 0 ? "dim" : null} />
          ))}
          {board.plan.tense.map((t, reel) => (t && !board.snap ? <Tension key={`${board.id}:${reel}`} from={board.plan.stops[reel - 1]!} to={board.plan.stops[reel]!} left={reel * cell} width={cell} color={frame} /> : null))}
          {board.plan.chasing.length && !board.snap ? <Suspense key={board.id} slot={slot} board={board} cell={cell} color={frame} /> : null}
          {board.lit && !still ? <Flash /> : null}
          {wins.length > 0 ? (
            <Drawn key={focus} width={cell * cols} still={still}>
              <Svg width={cell * cols} height={cell * game.rows}>
                {shown.map((w) => (
                  <Polyline key={w.line} points={w.cells.map(([reel, row]) => at(reel, row)).join(" ")} fill="none" stroke={LINE_COLORS[wins.indexOf(w) % LINE_COLORS.length]} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" opacity={0.85} />
                ))}
              </Svg>
            </Drawn>
          ) : null}
          {[...lit].map(([key, [reel, row]]) => (
            <Winner key={`${board.id}:${key}`} slot={slot} symbol={board.grid[row]![reel]!} cell={cell} left={reel * cell} top={row * cell} still={still} color={frame} ms={loop} run={focus} burst={!!board.lit} />
          ))}
          {one ? (
            <Animated.View key={`tag${one.line}`} entering={still ? undefined : ZoomIn.delay(DRAW_MS).duration(180)} style={[styles.tag, { left: one.cells[one.cells.length - 1]![0] * cell, top: (one.cells[one.cells.length - 1]![1] + 1) * cell - 22, width: cell }]} pointerEvents="none">
              <AppText style={styles.tagText}>{formatCoins(one.win)}</AppText>
            </Animated.View>
          ) : null}
          {board.respin && game.hold
            ? board.grid.flatMap((line, row) =>
                line.map((_, reel) =>
                  reel < board.respin!.stopped || board.held?.some((p) => p.row === row && p.reel === reel) ? null : <OpenCell key={`${row}:${reel}`} slot={slot} symbol={game.hold!.symbol} cell={cell} left={reel * cell} top={row * cell} from={((row * 3 + reel * 5) % 7) / 7} />,
                ),
              )
            : null}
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

/** The line of a win, drawn from left to right. */
function Drawn({ width, still, children }: { width: number; still: boolean; children: React.ReactNode }) {
  const t = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    t.value = withTiming(1, { duration: DRAW_MS, easing: Easing.out(Easing.quad) });
  }, [t]);
  const style = useAnimatedStyle(() => ({ width: t.value * width }));
  return (
    <Animated.View style={[styles.drawn, style]} pointerEvents="none">
      {children}
    </Animated.View>
  );
}

/** One flash of light over the reels when a feature starts. */
function Flash() {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withSequence(withTiming(0.42, { duration: 70 }), withTiming(0, { duration: 430 }));
  }, [t]);
  const style = useAnimatedStyle(() => ({ opacity: t.value }));
  return <Animated.View style={[StyleSheet.absoluteFill, styles.flash, style]} pointerEvents="none" />;
}

/** While a feature is one reel away: its symbols that have landed keep moving, and the rest of their reels goes dark. */
function Suspense({ slot, board, cell, color }: { slot: Props["slot"]; board: Board; cell: number; color: string }) {
  const { plan, grid } = board;
  const [landed, setLanded] = useState(0);
  useEffect(() => {
    const from = plan.tense.indexOf(true) - 1;
    const timers = plan.stops.map((ms, reel) => (reel >= from ? setTimeout(() => setLanded(reel + 1), ms + FEEL.settle) : undefined));
    timers.push(setTimeout(() => setLanded(0), plan.end));
    return () => timers.forEach(clearTimeout);
  }, [plan]);
  if (!landed) return null;
  const waiting = grid.flatMap((line, row) => line.slice(0, landed).flatMap((s, reel) => (plan.chasing.includes(s) ? [{ s, reel, row }] : [])));
  const ms = showMs(slot.anim, plan.chasing);
  return (
    <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(180)} style={StyleSheet.absoluteFill} pointerEvents="none" testID="studio-suspense">
      <View style={[styles.shade, { width: landed * cell }]} />
      {waiting.map(({ s, reel, row }) => (
        <Winner key={`${reel}:${row}`} slot={slot} symbol={s} cell={cell} left={reel * cell} top={row * cell} still={false} color={color} ms={ms} />
      ))}
    </Animated.View>
  );
}

interface WinnerProps {
  slot: Props["slot"];
  symbol: string;
  cell: number;
  left: number;
  top: number;
  still: boolean;
  color: string;
  /** How long it is shown for: its picture strip plays once in that time. */
  ms: number;
  /** Changes when another win is shown: everything starts again, together. */
  run?: number;
  burst?: boolean;
}

/** A symbol that pays or starts something. It jumps, light runs over it, and it plays its strip; without a strip it keeps beating. */
function Winner({ slot, symbol, cell, left, top, still, color, ms, run = 0, burst }: WinnerProps) {
  const strip = !!slot.anim[`anim_sym_${symbol.toLowerCase()}`];
  const jump = useSharedValue(0);
  const light = useSharedValue(0);
  const lag = (left / cell) * LAG_MS;
  useEffect(() => {
    if (still) return;
    const up = withTiming(1, { duration: 170, easing: Easing.out(Easing.back(2)) });
    jump.value = 0;
    jump.value = withDelay(lag, strip ? withSequence(up, withTiming(0.4, { duration: 320 })) : withRepeat(withSequence(up, withTiming(0, { duration: 570, easing: Easing.in(Easing.quad) })), -1));
    light.value = 0;
    light.value = withDelay(lag, withRepeat(withTiming(1, { duration: ms, easing: Easing.linear }), -1));
  }, [still, strip, lag, ms, run, jump, light]);
  const beat = useAnimatedStyle(() => ({ transform: [{ scale: 1 + jump.value * 0.13 }] }));
  const glow = useAnimatedStyle(() => ({ opacity: still ? 1 : 0.72 + Math.sin(light.value * Math.PI * 4) * 0.28 }));
  // The light crosses in the first third of the time.
  const shine = useAnimatedStyle(() => {
    const p = Math.min(1, light.value * 3);
    return { opacity: Math.sin(p * Math.PI) * 0.9, transform: [{ translateX: (p - 0.5) * cell * 1.8 }, { rotate: "20deg" }] };
  });
  return (
    <View style={[styles.cell, styles.over, { width: cell, height: cell, left, top }]} pointerEvents="none">
      <Animated.View style={[styles.halo, { borderColor: color, borderRadius: cell * 0.16 }, glow]} />
      <Animated.View style={beat}>
        <MovingSymbol slot={slot} symbol={symbol} size={Math.round(cell * 0.88)} still={still} ms={ms} run={run} />
        {still ? null : (
          <View style={[StyleSheet.absoluteFill, { overflow: "hidden", borderRadius: cell * 0.14 }]}>
            <Animated.View style={[styles.shine, { left: cell * 0.35, width: cell * 0.16, height: cell * 1.6, top: -cell * 0.35 }, shine]}>
              <LinearGradient colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.75)", "rgba(255,255,255,0)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            </Animated.View>
          </View>
        )}
      </Animated.View>
      {burst && !still ? <Burst cell={cell} color={color} lag={lag} /> : null}
    </View>
  );
}

const SPARKS = 8;
/** Sparks thrown out once from the middle of a cell. */
function Burst({ cell, color, lag }: { cell: number; color: string; lag: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withDelay(lag, withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [t, lag]);
  return (
    <>
      {Array.from({ length: SPARKS }, (_, i) => (
        <Spark key={i} t={t} angle={(i / SPARKS) * Math.PI * 2 + 0.3} far={cell * (i % 2 ? 0.95 : 0.7)} color={i % 2 ? color : "#FFF6D8"} />
      ))}
    </>
  );
}
function Spark({ t, angle, far, color }: { t: SharedValue<number>; angle: number; far: number; color: string }) {
  const style = useAnimatedStyle(() => ({
    opacity: t.value === 0 ? 0 : 1 - t.value,
    transform: [{ translateX: Math.cos(angle) * far * t.value }, { translateY: Math.sin(angle) * far * t.value + t.value * t.value * 14 }, { scale: 1.3 - t.value }],
  }));
  return <Animated.View style={[styles.spark, { backgroundColor: color }, style]} />;
}

/** An open cell in a respin: prizes fly past, with gaps between them. */
function OpenCell({ slot, symbol, cell, left, top, from }: { slot: Props["slot"]; symbol: string; cell: number; left: number; top: number; from: number }) {
  const t = useSharedValue(from);
  useEffect(() => {
    t.value = withRepeat(withTiming(from + 1, { duration: 190, easing: Easing.linear }), -1);
  }, [t, from]);
  // Two cells make a round, a prize and a gap.
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: ((t.value % 1) * 2 - 2) * cell }] }));
  return (
    <View style={[styles.over, styles.open, { width: cell, height: cell, left, top }]} pointerEvents="none">
      <Animated.View style={style}>
        {[0, 1].map((i) => (
          <View key={i} style={[styles.cell, { width: cell, height: cell, marginBottom: cell }]}>
            <PassingSymbol slot={slot} symbol={symbol} size={cell * 0.88} />
          </View>
        ))}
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
      <LinearGradient colors={["rgba(255,226,140,0.34)", "rgba(255,226,140,0)", "rgba(255,226,140,0.34)"]} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

interface ReelProps extends Pick<Props, "slot" | "game" | "cell" | "still" | "arming"> {
  reel: number;
  id: number;
  symbols: string[];
  stopAt: number;
  /** When this reel becomes the one everybody watches. */
  tenseFrom: number | null;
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

/** Speed going evenly from `a` to `b`, as an easing curve. */
const glide = (a: number, b: number) => (x: number) => {
  "worklet";
  return (2 * a * x + (b - a) * x * x) / (a + b);
};

/** One reel through one spin. Top to bottom: a symbol above the window, where it stops, what flies past, what was showing.
    `d` is how many symbols it has travelled; the middle of the strip is used over and over, so a long spin needs no more
    pictures than a short one. At rest only the window and its two neighbours are kept. */
function Run({ slot, game, reel, id, symbols, was, spins, stopAt, tenseFrom, snap, arming, cell, still, special, dim }: ReelProps & { was: string[]; spins: boolean }) {
  const rows = symbols.length;
  const [running, setRunning] = useState(spins && !snap && !still);
  const { above, passing, legs, lap, laps, total } = useMemo(() => {
    const s = game.reels[reel]!.symbols;
    const from = (id * 7 + reel * 11) % s.length;
    const run = reelRun(rows, Math.max(1, stopAt), tenseFrom);
    const one = (i: number) => s[(from + i) % s.length]!;
    return { ...run, above: one(s.length - 1), passing: Array.from({ length: ROLL + run.lap + rows + 1 }, (_, i) => one(i < ROLL ? i : ROLL + ((i - ROLL) % run.lap))) };
    // This strip lives for one spin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const d = useSharedValue(-FEEL.lift);
  const lift = useSharedValue(0);
  const land = useSharedValue(1);
  useEffect(() => {
    if (!running) return;
    if (snap || still) return setRunning(false);
    d.value = withSequence(...legs.map((l) => withTiming(l.to, { duration: l.ms, easing: glide(l.v0, l.v1) })), withTiming(total, { duration: FEEL.settle, easing: Easing.out(Easing.quad) }));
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
    lift.value = withTiming(arming && !still ? -cell * FEEL.lift : 0, { duration: 150, easing: Easing.out(Easing.quad) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arming]);
  const long = passing.length + rows;
  const move = useAnimatedStyle(() => {
    if (!running) return { transform: [{ translateY: lift.value }] };
    const at = d.value < rows ? d.value : d.value < rows + laps * lap ? rows + ((d.value - rows) % lap) : d.value - laps * lap;
    return { transform: [{ translateY: (at - long) * cell }] };
  });
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: land.value }] }));
  const list = running ? [above, ...symbols, ...passing, ...was, above] : [above, ...symbols, passing[0]!];
  // A tense reel ends slowly enough to read its last symbols.
  const clear = rows + (tenseFrom === null ? 0 : ROLL);
  return (
    <Animated.View style={[{ marginTop: -cell }, move]}>
      {list.map((s, i) => {
        const landed = i >= 1 && i <= rows;
        const Shown = running && i > clear && i <= rows + passing.length ? PassingSymbol : SlotSymbol;
        const Cell = landed && special.has(s) ? Animated.View : View; // over a hundred cells fly past: only these need to move by themselves
        return (
          <Cell key={i} style={[styles.cell, { width: cell, height: cell }, Cell === View ? null : pop, landed && dim && !running && styles[dim]]}>
            <Shown slot={slot} symbol={s} size={cell * 0.88} />
          </Cell>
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
  open: { overflow: "hidden" },
  dim: { opacity: 0.3 },
  drowned: { opacity: 0.1 },
  halo: { ...StyleSheet.absoluteFillObject, margin: 1, borderWidth: 3, backgroundColor: "rgba(255,226,140,0.22)" },
  shine: { position: "absolute" },
  drawn: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
  flash: { backgroundColor: "#FFF3C4" },
  shade: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: "rgba(2,6,14,0.55)" },
  spark: { position: "absolute", width: 6, height: 6, borderRadius: 3 },
  tension: { position: "absolute", top: 0, bottom: 0, borderWidth: 3 },
  tag: { position: "absolute", alignItems: "center" },
  tagText: { fontFamily: fonts.heavy, fontSize: 14, lineHeight: 20, color: "#FFFFFF", backgroundColor: "rgba(4,12,22,0.9)", borderRadius: 8, overflow: "hidden", paddingHorizontal: 7 },
});
