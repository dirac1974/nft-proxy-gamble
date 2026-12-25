import { useEffect, useRef, useState } from "react";
import { playSound } from "@/services/soundService";

/** Runs up to `target`, starting again from nothing after null. `tick` clicks while it runs. */
export function useCountUp(target: number | null, ms: number, tick: boolean): number | null {
  const [shown, setShown] = useState(target);
  const at = useRef(target ?? 0);
  useEffect(() => {
    if (target === null || ms <= 0 || target <= at.current) {
      at.current = target ?? 0;
      setShown(target);
      return;
    }
    const from = at.current;
    const start = Date.now();
    let clicked = 0;
    let frame = requestAnimationFrame(function step() {
      const now = Date.now();
      const t = Math.min(1, (now - start) / ms);
      at.current = Math.round(from + (target - from) * (1 - (1 - t) ** 2));
      setShown(at.current);
      if (tick && now - clicked > 90) {
        clicked = now;
        void playSound("slot_count_tick");
      }
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, ms, tick]);
  return target === null ? null : shown;
}
