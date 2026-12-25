import React, { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { LivingPicture, type Motes } from "@/components/art/LivingPicture";
import { Picture } from "@/components/art/Picture";
import type { PictureId } from "@/components/art/pictures";
import { useSettingsStore } from "@/stores/settingsStore";
import type { GameId } from "./games";

const ART: Record<GameId, { picture: PictureId; motes?: Motes }> = {
  slot: { picture: "tile_slot", motes: "embers" },
  "video-poker": { picture: "tile_poker", motes: "stars" },
  blackjack: { picture: "tile_blackjack", motes: "dust" },
  roulette: { picture: "tile_roulette", motes: "dust" },
  baccarat: { picture: "tile_baccarat", motes: "dust" },
  derby: { picture: "tile_derby", motes: "dust" },
  keno: { picture: "tile_keno", motes: "stars" },
  "keno-quad": { picture: "tile_keno4", motes: "stars" },
};

/** True while nothing should move: less motion is asked for, or another screen covers the lobby. */
export function useStill(): boolean {
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return useSettingsStore((s) => s.reduceMotion) || !focused;
}

/** The painting for one game, filling its box. */
export function GameArt({ game, width, height, count }: { game: GameId; width: number; height: number; count?: number }) {
  const { picture, motes } = ART[game];
  return (
    <LivingPicture width={width} height={height} motes={motes} count={count} still={useStill()}>
      <Picture id={picture} width={width} height={height} cover />
    </LivingPicture>
  );
}
