import React from "react";
import Svg, { Circle, Ellipse, G, Path, Rect, Text as SvgText } from "react-native-svg";
import { fonts } from "@/theme";

/** Saddlecloth colours in the usual racing order. */
export const SILKS: readonly { name: string; cloth: string; ink: string; coat: string; mane: string }[] = [
  { name: "Copper Comet", cloth: "#D0312D", ink: "#FFFFFF", coat: "#8A4B25", mane: "#3B1D0D" },
  { name: "Paper Lantern", cloth: "#F5F1E8", ink: "#1A1A1A", coat: "#B9B4AA", mane: "#6E6A63" },
  { name: "Harbour Bell", cloth: "#2A5FC4", ink: "#FFFFFF", coat: "#5E3A22", mane: "#22130B" },
  { name: "Sunday Brass", cloth: "#F2C230", ink: "#1A1A1A", coat: "#A8662F", mane: "#E3C79A" },
  { name: "Fern Hollow", cloth: "#1F8A4C", ink: "#FFFFFF", coat: "#4A2C1B", mane: "#1B0F09" },
  { name: "Inkwell Jack", cloth: "#17181C", ink: "#F2C230", coat: "#33302F", mane: "#0E0D0D" },
];

/** A painted tin racehorse at full stretch, facing right. */
export const Horse = React.memo(function Horse({ n, size }: { n: number; size: number }) {
  const s = SILKS[n - 1]!;
  const leg = { stroke: s.coat, strokeWidth: 4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none" };
  const far = { ...leg, stroke: s.mane, strokeWidth: 3.4 };
  return (
    <Svg width={size} height={size * 0.72} viewBox="0 0 100 72">
      {/* far legs */}
      <Path d="M30 42 L20 51 L8 52" {...far} />
      <Path d="M65 43 L77 49 L87 45" {...far} />
      {/* tail */}
      <Path d="M23 31 C14 26 9 31 2 29 C6 36 14 38 23 37 Z" fill={s.mane} />
      {/* body, neck and head */}
      <Path
        d="M22 33 C24 26 33 25 42 27 C51 29 58 27 64 23 C70 17 74 12 80 9 L82 4 L85 9 C89 11 93 16 97 20 C98 23 95 25 92 24 C88 22 85 21 82 21 C79 27 76 33 72 38 C68 44 61 45 54 44 C46 43 41 44 35 45 C27 46 20 42 22 33 Z"
        fill={s.coat}
        stroke="rgba(0,0,0,0.45)"
        strokeWidth={0.8}
      />
      {/* mane */}
      <Path d="M80 9 C74 10 67 16 62 24 C65 24 69 21 72 18 C74 15 77 12 81 11 Z" fill={s.mane} />
      <Circle cx={87.5} cy={14.5} r={1.1} fill="#0B0B0B" />
      {/* bridle */}
      <Path d="M90 15 L87 20 M88.5 17.5 C80 22 70 23 62 21" stroke="#1A1A1A" strokeWidth={0.9} fill="none" />
      {/* near legs */}
      <Path d="M29 41 L25 53 L13 60" {...leg} />
      <Path d="M68 41 L80 43 L91 52" {...leg} />
      {/* saddlecloth */}
      <Path d="M41 27 L56 27 L57 40 L42 40 Z" fill={s.cloth} stroke="rgba(0,0,0,0.5)" strokeWidth={0.8} />
      <SvgText x={49.4} y={38} fontSize={12} fontFamily={fonts.heavy} fontWeight="800" textAnchor="middle" fill={s.ink}>
        {String(n)}
      </SvgText>
      {/* jockey, crouched over the neck */}
      <Path d="M46 27 L54 20 L58 28" stroke="#F5F1E8" strokeWidth={4.4} strokeLinejoin="round" strokeLinecap="round" fill="none" />
      <Path d="M44 19 C47 11 56 9 62 12 L63 17 C57 18 53 21 49 23 Z" fill={s.cloth} stroke="rgba(0,0,0,0.5)" strokeWidth={0.8} />
      <Path d="M60 14 L68 20" stroke={s.cloth} strokeWidth={3.2} strokeLinecap="round" />
      <Circle cx={65} cy={9.5} r={4.4} fill={s.cloth} stroke="rgba(0,0,0,0.5)" strokeWidth={0.8} />
      <Path d="M67 10 L72 11" stroke="rgba(0,0,0,0.6)" strokeWidth={1.4} strokeLinecap="round" />
    </Svg>
  );
});

/** Numbered saddlecloth, used wherever a horse is named. */
export function Cloth({ n, size = 24 }: { n: number; size?: number }) {
  const s = SILKS[n - 1]!;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={1} y={1} width={22} height={22} rx={5} fill={s.cloth} stroke="rgba(255,255,255,0.35)" strokeWidth={1} />
      <SvgText x={12} y={17} fontSize={14} fontFamily={fonts.heavy} fontWeight="800" textAnchor="middle" fill={s.ink}>
        {String(n)}
      </SvgText>
    </Svg>
  );
}

export function Shadow({ size }: { size: number }) {
  return (
    <Svg width={size} height={size * 0.16} viewBox="0 0 100 16">
      <G>
        <Ellipse cx={50} cy={8} rx={42} ry={6.5} fill="rgba(0,0,0,0.34)" />
      </G>
    </Svg>
  );
}
