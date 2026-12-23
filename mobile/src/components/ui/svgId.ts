import { useId } from "react";

/**
 * Per-instance prefix for SVG gradient and clip ids. On web, ids are global and a
 * definition inside a hidden screen (the lobby under an open game) does not paint,
 * so two instances must never share one.
 */
export function useSvgId(name = ""): string {
  return `s${useId().replace(/[^a-zA-Z0-9]/g, "")}${name}-`;
}
