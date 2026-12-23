import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export const TABLET_WIDTH = 720;
export const DESKTOP_WIDTH = 1024;
export const SIDEBAR_WIDTH = 232;
/** The library default (49) cuts the labels off under the icon and dot. */
export const TAB_BAR_HEIGHT = 62;

export function useLayout() {
  const { width, height } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_WIDTH;
  return {
    width,
    height,
    isDesktop,
    isWide: width >= TABLET_WIDTH,
    /** Width left for a tab screen once the desktop sidebar is taken. */
    contentWidth: isDesktop ? width - SIDEBAR_WIDTH : width,
  };
}

/** Space a tab screen must leave for the (absolute) bottom tab bar; none on desktop. */
export function useTabBarPad(): number {
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  return isDesktop ? 0 : TAB_BAR_HEIGHT + insets.bottom;
}
