import React from "react";
import { StyleSheet, View } from "react-native";
import { LivingPicture } from "@/components/art/LivingPicture";
import { airOf } from "@/components/studioslot/Ambient";
import { Art, SlotSymbol } from "@/components/studioslot/SlotArt";
import type { SlotSummary } from "@/services/slotGames";
import { useStill } from "./GameArt";

/** A slot folder's lobby picture: its own `lobby_tile`, or else its first symbol in front of its scenery. */
export function StudioTileArt({ slot, width, height }: { slot: SlotSummary; width: number; height: number }) {
  const scenery = ["background_16x9", "background_9x16"].find((a) => slot.art[a]);
  const symbol = Object.keys(slot.art).find((a) => a.startsWith("sym_"))?.slice(4) ?? slot.title;
  const size = Math.min(width, height) * 0.8;
  const own = !!slot.art.lobby_tile;
  return (
    <LivingPicture width={width} height={height} motes={airOf(slot) ?? "dust"} still={useStill()}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: slot.palette.background }]}>
        {own || scenery ? <Art slot={slot} asset={own ? "lobby_tile" : scenery!} width={width} height={height} cover /> : null}
      </View>
      {own ? null : (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <SlotSymbol slot={slot} symbol={symbol} size={size} />
        </View>
      )}
    </LivingPicture>
  );
}

const styles = StyleSheet.create({ center: { alignItems: "center", justifyContent: "center" } });
