import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useWindowDimensions, type View } from "react-native";

// Pictures move only while someone can see them. Drawing them all the time would drain a phone's battery, and under an open
// sheet the blur would have to be worked out again for every frame.

let open = 0;
const watchers = new Set<() => void>();
const change = (by: number) => {
  open += by;
  watchers.forEach((f) => f());
};
const watch = (f: () => void) => {
  watchers.add(f);
  return () => void watchers.delete(f);
};

/** Tells the pictures behind an open sheet to stand still. */
export function useCoversScreen(visible: boolean): void {
  useEffect(() => {
    if (!visible) return;
    change(1);
    return () => change(-1);
  }, [visible]);
}

const isCovered = () => open > 0;
/** True while a sheet covers the screen. */
export const useCovered = (): boolean => useSyncExternalStore(watch, isCovered, isCovered);

/** A scrolling list that says when it has moved. `bottom` is the height the tab bar covers. */
export interface Scroller {
  bottom: number;
  subscribe: (f: () => void) => () => void;
}
export const ScrollerContext = createContext<Scroller | null>(null);

/** For the list: put `scroller` in the context, and call `moved` on scroll and when the content changes size. */
export function useScroller(bottom: number): { scroller: Scroller; moved: () => void } {
  const all = useRef(new Set<() => void>()).current;
  const moved = useCallback(() => all.forEach((f) => f()), [all]);
  const scroller = useMemo<Scroller>(
    () => ({
      bottom,
      subscribe: (f) => {
        all.add(f);
        return () => void all.delete(f);
      },
    }),
    [bottom, all],
  );
  return { scroller, moved };
}

const SLACK = 24;

/** Whether the view is wholly in sight in its list. Always true outside a `ScrollerContext`. */
export function useInSight(ref: React.RefObject<View | null>): boolean {
  const scroller = useContext(ScrollerContext);
  const { height } = useWindowDimensions();
  const [seen, setSeen] = useState(!scroller);
  useEffect(() => {
    if (!scroller) return;
    let on = true;
    const look = () =>
      ref.current?.measureInWindow((_x, y, _w, h) => {
        if (on) setSeen(h > 0 && y > -SLACK && y + h < height - scroller.bottom + SLACK);
      });
    // On a phone the list is laid out a little after this effect runs.
    const first = [0, 400].map((ms) => setTimeout(look, ms));
    const stop = scroller.subscribe(look);
    return () => {
      on = false;
      first.forEach(clearTimeout);
      stop();
    };
  }, [scroller, height, ref]);
  return seen;
}
