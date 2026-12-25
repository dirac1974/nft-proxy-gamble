import React, { memo } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { LivingPicture } from "@/components/art/LivingPicture";
import { Picture } from "@/components/art/Picture";

/** The festival night behind the reels, with embers rising from the town. */
export const SlotBackdrop = memo(function SlotBackdrop({ width, height, still }: { width: number; height: number; still: boolean }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LivingPicture width={width} height={height} motes="embers" count={10} drift={false} still={still}>
        <Picture id={width > height ? "bg_slot_wide" : "bg_slot_tall"} width={width} height={height} cover />
      </LivingPicture>
      <LinearGradient colors={["rgba(7,9,20,0.78)", "rgba(7,9,20,0)", "rgba(7,9,20,0)", "rgba(7,9,20,0.82)"]} locations={[0, 0.16, 0.62, 0.95]} style={StyleSheet.absoluteFill} />
    </View>
  );
});
