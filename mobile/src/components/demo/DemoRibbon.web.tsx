import React from "react";
import { StyleSheet, View } from "react-native";
import { createPortal } from "react-dom";
import { DEMO_RIBBON } from "@/config/brand";
import { fonts, palette } from "@/theme";

export const RIBBON_HEIGHT = 22;

// Portalled into <body> so it stays above React Native Web's modal portals.
export function DemoRibbon() {
  return (
    <>
      {/* Space the app so nothing hides under the fixed bar. */}
      <div style={{ height: RIBBON_HEIGHT, flexShrink: 0 }} />
      {createPortal(
        <div
          role="note"
          data-testid="demo-ribbon"
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            height: RIBBON_HEIGHT,
            zIndex: 2147483000,
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.rubyDeep,
            color: palette.text,
            fontFamily: `${fonts.bold}, system-ui, sans-serif`,
            fontSize: 11,
            letterSpacing: 1.4,
          }}
        >
          {DEMO_RIBBON}
        </div>,
        document.body,
      )}
    </>
  );
}

/** The bar above already covers modals, and browsers have no notch to avoid. */
export function ModalRoot({ children }: { children: React.ReactNode }) {
  return <View style={StyleSheet.absoluteFill}>{children}</View>;
}
