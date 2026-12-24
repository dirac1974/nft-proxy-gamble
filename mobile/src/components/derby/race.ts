// The race animation. The finishing order is decided before the horses move
// (see derbyFair.ts); this only draws a race that ends in that order.

export const LAPS = 2;
export const RACE_MS = 9500;
const FIRST_HOME = 0.8; // the winner crosses the line at 80% of the clip
const GAP = 0.022; // between one horse and the next
const RUN_OUT = 0.16; // laps the winner carries on past the line

export interface HorsePlan {
  home: number; // share of the clip when this horse crosses the line
  sway: number; // how far it drifts ahead of and behind an even pace, in laps
  beats: number;
  phase: number;
  runOut: number;
}

/** One plan per horse (index 0 = horse 1). `salt` is any number that varies between races. */
export function racePlan(finish: readonly number[], salt: number): HorsePlan[] {
  return finish.map((_, i) => {
    const place = finish.indexOf(i + 1);
    const r = (k: number) => {
      const x = Math.sin((salt % 1000) * 12.9898 + (i + 1) * 78.233 + k * 37.719) * 43758.5453;
      return x - Math.floor(x);
    };
    return {
      home: FIRST_HOME + place * GAP,
      sway: 0.045 + r(1) * 0.035,
      beats: 1.2 + r(2) * 1.1,
      phase: r(3) * Math.PI * 2,
      runOut: RUN_OUT - place * 0.024,
    };
  });
}

/** Laps covered at time t (0 to 1). Never goes backwards; exactly LAPS at `home`. */
export function lapsAt(p: HorsePlan, t: number): number {
  "worklet";
  if (t >= p.home) {
    const left = 1 - p.home;
    const s = left > 0 ? Math.min(1, (t - p.home) / left) : 1;
    return LAPS + p.runOut * (1 - (1 - s) * (1 - s));
  }
  const s = t / p.home;
  // Slow away from the gate, then an even pace with sways that vanish at both ends.
  const pace = s < 0.08 ? (s * s) / 0.16 : s - 0.04;
  const swell = Math.sin(Math.PI * s);
  return (LAPS * pace) / 0.96 + p.sway * swell * swell * Math.sin(2 * Math.PI * p.beats * s + p.phase);
}

export interface TrackPoint {
  x: number;
  y: number;
  scale: number;
  /** Heading across the screen: 1 right, -1 left. */
  heading: number;
}

/** Share of the half-width where the finish post stands, right of centre on the near side. */
const POST_ANGLE = Math.PI * 0.36;

/** Lane 0 is the rail. Horses run anticlockwise: left to right on the near side. */
export function trackPoint(laps: number, lane: number, w: number, h: number): TrackPoint {
  "worklet";
  const a = POST_ANGLE - laps * 2 * Math.PI;
  const out = 0.71 + lane * 0.035;
  const y = Math.sin(a);
  return {
    x: w / 2 + Math.cos(a) * (w / 2) * out,
    // On the far side the lanes lie closer together, which also keeps the outside horse within the picture.
    y: h * 0.5 + y * (h / 2) * (y < 0 ? 0.64 + lane * 0.024 : out - 0.02),
    scale: 0.8 + 0.2 * y,
    heading: Math.sin(a),
  };
}
