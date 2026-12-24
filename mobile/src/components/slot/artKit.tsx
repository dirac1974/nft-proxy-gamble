import React from "react";
import { Stop } from "react-native-svg";
import { palette } from "@/theme";

// Shared art-direction primitives for Lion Lantern Night. No SVG filters anywhere:
// bevels = stacked strokes (ink → goldDeep → goldLight), inner shadow = clipped
// radial, rim light = thin white arc, sheen = low-opacity diagonal band, glow =
// concentric low-opacity strokes.

export const C = {
  ink: palette.goldInk, // #2A1A00
  goldL: palette.goldLight,
  gold: palette.gold,
  goldD: palette.goldDeep,
  rubyL: palette.rubyLight,
  ruby: palette.ruby,
  rubyD: palette.rubyDeep,
  lacquer: "#5E0F1B",
  jadeL: "#8FE3C0",
  jade: "#2E9E7A",
  jadeD: "#145440",
  indigoL: "#3B3F8F",
  indigo: "#1B1F4A",
  indigoD: "#0B0D24",
  ivory: "#FFF4DC",
  night: "#0A0C20",
  black: "#141414",
} as const;

export function f(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

export function polar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const t = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
}

export function goldStops(flip = false): React.ReactElement[] {
  const stops: [string, string][] = flip
    ? [["0", C.goldD], ["0.35", C.gold], ["0.6", C.goldL], ["1", C.goldD]]
    : [["0", C.goldL], ["0.42", C.gold], ["0.78", C.goldD], ["1", C.gold]];
  return stops.map(([o, c]) => <Stop key={o} offset={o} stopColor={c} />);
}
