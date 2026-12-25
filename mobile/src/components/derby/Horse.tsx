import React from "react";
import { View } from "react-native";
import Svg, { Ellipse, G, Rect, Text as SvgText } from "react-native-svg";
import { FrameStrip } from "@/components/art/FrameStrip";
import { Picture } from "@/components/art/Picture";
import type { PictureId } from "@/components/art/pictures";
import { fonts } from "@/theme";

/** Saddlecloth colours in the usual racing order. */
export const SILKS: readonly { name: string; cloth: string; ink: string }[] = [
  { name: "Copper Comet", cloth: "#D0312D", ink: "#FFFFFF" },
  { name: "Paper Lantern", cloth: "#F5F1E8", ink: "#1A1A1A" },
  { name: "Harbour Bell", cloth: "#2A5FC4", ink: "#FFFFFF" },
  { name: "Sunday Brass", cloth: "#F2C230", ink: "#1A1A1A" },
  { name: "Fern Hollow", cloth: "#1F8A4C", ink: "#FFFFFF" },
  { name: "Inkwell Jack", cloth: "#17181C", ink: "#F2C230" },
];

export const HORSE_PICTURES: readonly PictureId[] = ["track", "horse_1", "horse_2", "horse_3", "horse_4", "horse_5", "horse_6"];
const FRAMES = 7;
/** Height of a frame as a share of its width. */
export const HORSE_RATIO = 152 / 224;

/** A painted tin racehorse with its jockey, facing right. Gallops while `running`. */
export const Horse = React.memo(function Horse({ n, size, running }: { n: number; size: number; running: boolean }) {
  const height = size * HORSE_RATIO;
  const picture = <Picture id={`horse_${n}` as PictureId} width={size * FRAMES} height={height} />;
  if (!running) return <View style={{ width: size, height, overflow: "hidden" }}>{picture}</View>;
  return (
    <FrameStrip frames={FRAMES} ms={430 + n * 9} from={((n * 3) % FRAMES) / FRAMES} width={size} height={height}>
      {picture}
    </FrameStrip>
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
