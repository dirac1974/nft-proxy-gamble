import React, { memo } from "react";
import { FrameStrip } from "@/components/art/FrameStrip";
import { Picture } from "@/components/art/Picture";
import type { PictureId } from "@/components/art/pictures";
import type { FeatureOptionId, SlotSymbolId } from "./slotMath";

const STILL: Record<SlotSymbolId, PictureId> = {
  WILD: "sym_wild",
  SCAT: "sym_scat",
  LION: "sym_lion",
  CRANE: "sym_crane",
  LANTERN: "sym_lantern",
  LOTUS: "sym_lotus",
  PEONY_FAN: "sym_fan",
  A: "sym_a",
  K: "sym_k",
  Q: "sym_q",
  J: "sym_j",
  "10": "sym_10",
  "9": "sym_9",
};
const FRAMES = 16;
// `zoom`: the frames leave room for the movement, so they are drawn larger to match the still picture.
const MOVING: Partial<Record<SlotSymbolId, { picture: PictureId; ms: number; zoom?: number }>> = {
  WILD: { picture: "anim_wild", ms: 1500 },
  SCAT: { picture: "anim_scat", ms: 1200 },
  LION: { picture: "anim_lion", ms: 1300, zoom: 1.14 },
  CRANE: { picture: "anim_crane", ms: 1400, zoom: 1.1 },
  LANTERN: { picture: "anim_lantern", ms: 1700 },
  LOTUS: { picture: "anim_lotus", ms: 1700 },
  PEONY_FAN: { picture: "anim_fan", ms: 1700 },
};

export const LANTERNS: Record<FeatureOptionId, PictureId> = {
  jade: "lantern_jade",
  ruby: "lantern_ruby",
  gold: "lantern_gold",
  imperial: "lantern_imperial",
};

/** Everything the screen can show, fetched before the first spin. */
export const SLOT_PICTURES: readonly PictureId[] = [...Object.values(STILL), ...Object.values(MOVING).map((m) => m.picture), ...Object.values(LANTERNS)];

export const SymbolArt = memo(function SymbolArt({ symbol, size }: { symbol: SlotSymbolId; size: number }) {
  return <Picture id={STILL[symbol] ?? STILL.A} width={size} height={size} testID={`sym-${symbol}`} />;
});

/** A winning symbol. The letters have no movement of their own. */
export const MovingSymbolArt = memo(function MovingSymbolArt({ symbol, size, still, ms, run }: { symbol: SlotSymbolId; size: number; still: boolean; ms?: number; run?: number }) {
  const strip = MOVING[symbol];
  if (!strip || still) return <SymbolArt symbol={symbol} size={size} />;
  const box = Math.round(size * (strip.zoom ?? 1));
  return (
    <FrameStrip frames={FRAMES} ms={ms ?? strip.ms} run={run} width={box} height={box}>
      <Picture id={strip.picture} width={box * FRAMES} height={box} />
    </FrameStrip>
  );
});
