import React, { memo, useEffect } from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import { Asset } from "expo-asset";
import { PICTURES, type PictureId } from "./pictures";

interface PictureProps {
  id: PictureId;
  width: number;
  height: number;
  /** Fill the box and crop what sticks out. */
  cover?: boolean;
  style?: StyleProp<ImageStyle>;
  testID?: string;
}

/** One of the pictures that ship with the app. Decoration only: whatever it stands for is said in text beside it. */
export const Picture = memo(function Picture({ id, width, height, cover, style, testID }: PictureProps) {
  return (
    <Image
      source={PICTURES[id]}
      style={[{ width, height }, style]}
      resizeMode={cover ? "cover" : "stretch"}
      fadeDuration={0}
      accessible={false}
      accessibilityIgnoresInvertColors
      testID={testID}
    />
  );
});

const ready = new Map<PictureId, Promise<unknown>>();
const load = (id: PictureId) => {
  let p = ready.get(id);
  if (!p) ready.set(id, (p = Asset.fromModule(PICTURES[id]).downloadAsync().catch(() => ready.delete(id))));
  return p;
};

/** Fetches pictures before they are needed, so a card does not turn over blank. */
export function usePictures(ids: readonly PictureId[]): void {
  useEffect(() => ids.forEach((id) => void load(id)), [ids]);
}
