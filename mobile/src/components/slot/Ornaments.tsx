import React, { memo } from "react";
import { View } from "react-native";
import { Picture } from "@/components/art/Picture";
import { useSvgId } from "@/components/ui/svgId";
import Svg, { Circle, Defs, Ellipse, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop, Text as SvgText } from "react-native-svg";
import { fonts } from "@/theme";
import type { FeatureOptionId } from "./slotMath";
import { C, goldStops, f, polar } from "./artKit";
import { LANTERNS } from "./SymbolArt";

// Title wordmark, lanterns, lantern tokens, spin button face, tier plaques.
// All original art; no SVG filters (stacked strokes + gradients only).

// ── cartouche with ruyi-cloud ends (title + tier plaques) ───────────────────
export function cartouchePath(w: number, h: number, inset = 0): string {
  const i = inset;
  const e = h * 0.42; // end depth
  const t = i;
  const b = h - i;
  const m = h / 2;
  return [
    `M${f(e + i)} ${f(t)}`,
    `L${f(w - e - i)} ${f(t)}`,
    `C${f(w - e * 0.5 - i)} ${f(t)} ${f(w - e * 0.35 - i)} ${f(m - h * 0.26)} ${f(w - e * 0.1 - i * 0.6)} ${f(m - h * 0.2)}`,
    `C${f(w - i * 0.4)} ${f(m - h * 0.14)} ${f(w - i * 0.4)} ${f(m + h * 0.14)} ${f(w - e * 0.1 - i * 0.6)} ${f(m + h * 0.2)}`,
    `C${f(w - e * 0.35 - i)} ${f(m + h * 0.26)} ${f(w - e * 0.5 - i)} ${f(b)} ${f(w - e - i)} ${f(b)}`,
    `L${f(e + i)} ${f(b)}`,
    `C${f(e * 0.5 + i)} ${f(b)} ${f(e * 0.35 + i)} ${f(m + h * 0.26)} ${f(e * 0.1 + i * 0.6)} ${f(m + h * 0.2)}`,
    `C${f(i * 0.4)} ${f(m + h * 0.14)} ${f(i * 0.4)} ${f(m - h * 0.14)} ${f(e * 0.1 + i * 0.6)} ${f(m - h * 0.2)}`,
    `C${f(e * 0.35 + i)} ${f(m - h * 0.26)} ${f(e * 0.5 + i)} ${f(t)} ${f(e + i)} ${f(t)}`,
    "Z",
  ].join(" ");
}

const brush = (x: number, y: number, len: number, dir: 1 | -1, lift: number): string => {
  const x1 = x + len * dir;
  return `M${f(x)} ${f(y)} C${f(x + len * 0.3 * dir)} ${f(y - lift)} ${f(x + len * 0.7 * dir)} ${f(y - lift * 1.2)} ${f(x1)} ${f(y - lift * 0.4)} C${f(x + len * 0.68 * dir)} ${f(y - lift * 0.5)} ${f(x + len * 0.32 * dir)} ${f(y + lift * 0.1)} ${f(x)} ${f(y + 1.6)} Z`;
};

export function SealMark({ x, y, s, rot = -6 }: { x: number; y: number; s: number; rot?: number }) {
  // Original seal: square chop with a stylised lantern-and-paw mark (no characters).
  return (
    <G transform={`rotate(${rot} ${f(x + s / 2)} ${f(y + s / 2)})`}>
      <Rect x={x} y={y} width={s} height={s} rx={s * 0.12} fill={C.ruby} stroke={C.rubyD} strokeWidth={s * 0.05} />
      <Rect x={x + s * 0.1} y={y + s * 0.1} width={s * 0.8} height={s * 0.8} rx={s * 0.08} fill="none" stroke="#FFE6E0" strokeWidth={s * 0.06} />
      <Ellipse cx={x + s * 0.5} cy={y + s * 0.44} rx={s * 0.2} ry={s * 0.18} fill="none" stroke="#FFE6E0" strokeWidth={s * 0.07} />
      <Line x1={x + s * 0.5} y1={y + s * 0.62} x2={x + s * 0.5} y2={y + s * 0.78} stroke="#FFE6E0" strokeWidth={s * 0.07} />
      <Line x1={x + s * 0.3} y1={y + s * 0.78} x2={x + s * 0.7} y2={y + s * 0.78} stroke="#FFE6E0" strokeWidth={s * 0.07} />
      <Circle cx={x + s * 0.26} cy={y + s * 0.24} r={s * 0.05} fill="#FFE6E0" />
    </G>
  );
}

const TW = 360;
const TH = 104;
export const TitleWordmark = memo(function TitleWordmark({ width, height, mode = "base" }: { width: number; height: number; mode?: "base" | "free" }) {
  const uid = useSvgId();
  const outer = cartouchePath(TW - 20, TH - 14, 0);
  const inner = cartouchePath(TW - 20, TH - 14, 7);
  const lacquer = mode === "free" ? ["#3FB98E", C.jade, C.jadeD] : [C.rubyL, C.ruby, C.lacquer];
  const text = { x: TW / 2, textAnchor: "middle" as const, fontFamily: fonts.displayBlack };
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${TW} ${TH}`} accessibilityLabel="Lion Lantern Night" accessibilityRole="image">
      <Defs>
        <LinearGradient id={`${uid}tw-g`} x1="0" y1="0" x2="0.2" y2="1">
          {goldStops()}
        </LinearGradient>
        <LinearGradient id={`${uid}tw-l-${mode}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={lacquer[0]} />
          <Stop offset="0.45" stopColor={lacquer[1]} />
          <Stop offset="1" stopColor={lacquer[2]} />
        </LinearGradient>
        <LinearGradient id={`${uid}tw-t`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFF8DC" />
          <Stop offset="0.38" stopColor={C.goldL} />
          <Stop offset="0.62" stopColor={C.gold} />
          <Stop offset="1" stopColor={C.goldD} />
        </LinearGradient>
        <RadialGradient id={`${uid}tw-s`} cx="50%" cy="30%" r="70%">
          <Stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <Stop offset="1" stopColor="#000" stopOpacity="0.45" />
        </RadialGradient>
      </Defs>
      <G transform="translate(10 8)">
        <Path d={outer} transform="translate(0 3)" fill="#000" opacity={0.4} />
        <Path d={outer} fill={C.ink} />
        <Path d={cartouchePath(TW - 20, TH - 14, 1.6)} fill={`url(#${uid}tw-g)`} />
        <Path d={cartouchePath(TW - 20, TH - 14, 1.6)} fill="none" stroke={C.goldL} strokeWidth={0.75} />
        <Path d={cartouchePath(TW - 20, TH - 14, 5.6)} fill={C.ink} />
        <Path d={inner} fill={`url(#${uid}tw-l-${mode})`} />
        <Path d={inner} fill={`url(#${uid}tw-s)`} />
        <Path d={cartouchePath(TW - 20, TH - 14, 10)} fill="none" stroke={C.gold} strokeWidth={0.9} opacity={0.8} />
        <Path d={`M${(TW - 20) * 0.12} 9 L${(TW - 20) * 0.88} 9`} stroke="#fff" strokeOpacity={0.45} strokeWidth={1.2} strokeLinecap="round" />
      </G>
      {/* brush flourishes */}
      <Path d={brush(122, 80, 64, -1, 7)} fill={`url(#${uid}tw-g)`} stroke={C.ink} strokeWidth={0.8} />
      <Path d={brush(238, 80, 64, 1, 7)} fill={`url(#${uid}tw-g)`} stroke={C.ink} strokeWidth={0.8} />
      <Circle cx={52} cy={76} r={2.2} fill={C.goldL} />
      <Circle cx={308} cy={76} r={2.2} fill={C.goldL} />
      {/* wordmark: drop shadow → ink → deep → gold face → rim light */}
      <SvgText {...text} x={TW / 2 + 1.6} y={57.5} fontSize={30} letterSpacing={2.4} fill="#000" opacity={0.55}>
        LION LANTERN
      </SvgText>
      <SvgText {...text} y={55} fontSize={30} letterSpacing={2.4} fill="none" stroke={C.ink} strokeWidth={6} strokeLinejoin="round">
        LION LANTERN
      </SvgText>
      <SvgText {...text} y={55} fontSize={30} letterSpacing={2.4} fill="none" stroke={C.goldD} strokeWidth={3.2} strokeLinejoin="round">
        LION LANTERN
      </SvgText>
      <SvgText {...text} y={55} fontSize={30} letterSpacing={2.4} fill={`url(#${uid}tw-t)`} stroke="#7A5418" strokeWidth={0.6}>
        LION LANTERN
      </SvgText>
      <SvgText {...text} y={82} fontSize={18} letterSpacing={9} fill="none" stroke={C.ink} strokeWidth={4.4} strokeLinejoin="round">
        NIGHT
      </SvgText>
      <SvgText {...text} y={82} fontSize={18} letterSpacing={9} fill={C.ivory} stroke={C.goldD} strokeWidth={0.6}>
        NIGHT
      </SvgText>
      <SealMark x={300} y={58} s={24} />
    </Svg>
  );
});

// ── lanterns ─────────────────────────────────────────────────────────────────
/** Hangs in the title band and sways. */
export const HangingLantern = memo(function HangingLantern({ size, hue = "ruby" }: { size: number; hue?: "ruby" | "gold" }) {
  return (
    <View style={{ width: size * 0.7, height: size, alignItems: "center" }}>
      <Picture id={hue === "ruby" ? "sym_lantern" : LANTERNS.gold} width={size} height={size} />
    </View>
  );
});

/** One of the four lanterns that stand for the free-game choices. */
export const LanternToken = memo(function LanternToken({ kind, size }: { kind: FeatureOptionId; size: number }) {
  return <Picture id={LANTERNS[kind]} width={size} height={size} />;
});

// ── round SPIN button face (gold bevel, ruby core) ───────────────────────────
export const SpinButtonFace = memo(function SpinButtonFace({ size, mode = "base" }: { size: number; mode?: "base" | "free" }) {
  const uid = useSvgId();
  const core = mode === "free" ? ["#9FF0CF", C.jade, C.jadeD] : ["#FF8A8A", C.ruby, "#4A0710"];
  const studs = Array.from({ length: 12 }, (_, i) => polar(50, 50, 42.6, i * 30));
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityElementsHidden importantForAccessibility="no">
      <Defs>
        <LinearGradient id={`${uid}sb-g`} x1="0" y1="0" x2="0.3" y2="1">
          {goldStops()}
        </LinearGradient>
        <RadialGradient id={`${uid}sb-c-${mode}`} cx="45%" cy="35%" r="65%">
          <Stop offset="0" stopColor={core[0]} />
          <Stop offset="0.5" stopColor={core[1]} />
          <Stop offset="1" stopColor={core[2]} />
        </RadialGradient>
        <LinearGradient id={`${uid}sb-h`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <Stop offset="1" stopColor="#fff" stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Circle cx={50} cy={52} r={48} fill="#000" opacity={0.4} />
      <Circle cx={50} cy={50} r={48} fill={C.ink} />
      <Circle cx={50} cy={50} r={46.4} fill={`url(#${uid}sb-g)`} />
      <Circle cx={50} cy={50} r={46.4} fill="none" stroke={C.goldL} strokeWidth={0.75} />
      {studs.map((s, i) => (
        <Circle key={i} cx={s.x} cy={s.y} r={1.3} fill={C.goldL} stroke={C.ink} strokeWidth={0.4} />
      ))}
      <Circle cx={50} cy={50} r={38.6} fill={C.ink} />
      <Circle cx={50} cy={50} r={37.6} fill={C.goldD} />
      <Circle cx={50} cy={50} r={36.4} fill={`url(#${uid}sb-c-${mode})`} />
      <Circle cx={50} cy={50} r={30} fill="none" stroke={C.gold} strokeWidth={0.9} opacity={0.55} />
      <Ellipse cx={50} cy={30} rx={24} ry={12} fill={`url(#${uid}sb-h)`} />
    </Svg>
  );
});

// ── BIG / MEGA / EPIC tier plaque ────────────────────────────────────────────
export const TierPlaqueArt = memo(function TierPlaqueArt({ width, label, tone }: { width: number; label: string; tone: "big" | "mega" | "epic" }) {
  const uid = useSvgId();
  const W = 320;
  const H = 120;
  const lac = tone === "epic" ? ["#9C7BFF", "#4B2E9E", "#1A0E44"] : tone === "mega" ? ["#5FD3A8", C.jade, C.jadeD] : [C.rubyL, C.ruby, C.lacquer];
  const text = { x: W / 2, y: 80, textAnchor: "middle" as const, fontFamily: fonts.displayBlack, fontSize: 46, letterSpacing: 3 };
  return (
    <Svg width={width} height={(width * H) / W} viewBox={`0 0 ${W} ${H}`} accessibilityElementsHidden importantForAccessibility="no">
      <Defs>
        <LinearGradient id={`${uid}tp-g`} x1="0" y1="0" x2="0.2" y2="1">
          {goldStops()}
        </LinearGradient>
        <LinearGradient id={`${uid}tp-l-${tone}`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={lac[0]} />
          <Stop offset="0.5" stopColor={lac[1]} />
          <Stop offset="1" stopColor={lac[2]} />
        </LinearGradient>
        <LinearGradient id={`${uid}tp-t`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFBEA" />
          <Stop offset="0.45" stopColor={C.goldL} />
          <Stop offset="0.7" stopColor={C.gold} />
          <Stop offset="1" stopColor={C.goldD} />
        </LinearGradient>
      </Defs>
      <G transform="translate(6 10)">
        <Path d={cartouchePath(W - 12, H - 20)} fill={C.ink} />
        <Path d={cartouchePath(W - 12, H - 20, 1.8)} fill={`url(#${uid}tp-g)`} />
        <Path d={cartouchePath(W - 12, H - 20, 6.5)} fill={C.ink} />
        <Path d={cartouchePath(W - 12, H - 20, 7.6)} fill={`url(#${uid}tp-l-${tone})`} />
        <Path d={cartouchePath(W - 12, H - 20, 12)} fill="none" stroke={C.gold} strokeWidth={1} opacity={0.8} />
      </G>
      <SvgText {...text} fill="none" stroke={C.ink} strokeWidth={8} strokeLinejoin="round">
        {label}
      </SvgText>
      <SvgText {...text} fill="none" stroke={C.goldD} strokeWidth={4.4} strokeLinejoin="round">
        {label}
      </SvgText>
      <SvgText {...text} fill={`url(#${uid}tp-t)`} stroke="#7A5418" strokeWidth={0.8}>
        {label}
      </SvgText>
    </Svg>
  );
});

// ── scroll for the FREE GAMES intro ──────────────────────────────────────────
export const ScrollPaper = memo(function ScrollPaper({ width, height }: { width: number; height: number }) {
  const uid = useSvgId();
  return (
    <Svg width={width} height={height} viewBox="0 0 300 120" preserveAspectRatio="none" accessibilityElementsHidden importantForAccessibility="no">
      <Defs>
        <LinearGradient id={`${uid}sp-p`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFF8E6" />
          <Stop offset="0.5" stopColor="#F3DFB2" />
          <Stop offset="1" stopColor="#D9BC82" />
        </LinearGradient>
      </Defs>
      <Rect x={14} y={8} width={272} height={104} fill={`url(#${uid}sp-p)`} stroke={C.ink} strokeWidth={1.5} />
      <Rect x={22} y={15} width={256} height={90} fill="none" stroke={C.ruby} strokeWidth={1.4} />
      <Rect x={26} y={19} width={248} height={82} fill="none" stroke={C.ruby} strokeWidth={0.6} />
    </Svg>
  );
});
