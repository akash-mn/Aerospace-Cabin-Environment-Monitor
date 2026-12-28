import {
  clamp,
  dew,
  limits,
  round,
  type Mode,
  type Phase,
  type Point,
  type Probe,
} from "../lib/types";
export type Setup = {
  phase: Phase;
  mode: Mode;
  wall: number;
  pressure: number;
  airframe: "Generic" | "Composite" | "Aluminum";
  coolAt: number;
  target: number;
};
export const initial: Setup = {
  phase: "GROUND",
  mode: "ramp",
  wall: 20,
  pressure: 101325,
  airframe: "Generic",
  coolAt: 720,
  target: 22,
};
export const phasePa = {
  GROUND: 101325,
  BOARD: 101325,
  CLIMB: 90000,
  CRUISE: 81200,
  DESCENT: 92500,
};
function sensor(x: number, y: number): Probe {
  const temp = round(x, 2),
    hum = round(y);
  return { temp, hum, dew: dew(temp, hum) };
}
export function simulate(s: Setup): Point[] {
  const { mode, phase, wall, pressure, coolAt } = s;
  const band = { ...limits(phase), targetC: s.target };
  const points: Point[] = [];
  let plant = 22,
    angle = 30,
    integral = 0,
    last = 0;
  for (let sec = 0; sec <= 1200; sec += 2) {
    const min = sec / 60,
      load = mode === "pid" && sec < coolAt;
    let delta = Math.min(min * 0.4, 4);
    if (sec > coolAt)
      delta = Math.max(
        0,
        Math.min(4, (0.4 * coolAt) / 60) - (sec - coolAt) / 120,
      );
    if (mode === "pid" && sec)
      plant += (2 / 44) * (18 + (12 * angle) / 90 + (load ? 9 : 0) - plant);
    if (!["ramp", "drift", "gap", "common"].includes(mode)) delta = 0;
    const t =
      mode === "pid"
        ? plant
        : mode === "spike" && sec === 600
          ? 32
          : 22 + delta;
    const h =
      mode === "moisture"
        ? Math.min(85, 45 + min * 4)
        : mode === "dry"
          ? Math.max(4, 45 - min * 4)
          : 45 + delta * 3;
    const gap = mode === "gap" && sec >= 540 && sec < 630;
    const a = gap ? null : sensor(t, h),
      b = gap ? null : sensor(mode === "drift" ? 22 : t, h);
    if (!a || !b || Math.abs(a.temp - b.temp) > 2.5) {
      angle = 0;
      integral = 0;
      last = 0;
    } else {
      const e = s.target - (a.temp + b.temp) / 2;
      const next = clamp(integral + 2 * e, -25, 25);
      const raw = 30 + 17 * e + 0.42 * next + 2 * (e - last);
      if ((raw >= 0 && raw <= 90) || (raw > 90 && e < 0) || (raw < 0 && e > 0))
        integral = next;
      angle = clamp(raw + 0.42 * (integral - next), 0, 90);
      last = e;
    }
    const mid = sensor(
      21.85 + 0.16 * Math.sin(sec / 33) + 0.1 * Math.sin(sec / 8),
      43 + 0.7 * Math.sin(sec / 31),
    );
    const front = sensor(
      22 +
        0.1 * Math.sin((sec * Math.PI) / 24) +
        0.025 * Math.sin((sec * Math.PI) / 6),
      45 + 0.35 * Math.sin((sec * Math.PI) / 30),
    );
    points.push({
      id: "sim:" + sec,
      session: "sim",
      t: sec * 1000,
      sec,
      mode,
      phase,
      limits: band,
      probes: [front, mid, a, b],
      surface: wall,
      pressure,
      trim: round(angle),
      load,
    });
  }
  return points;
}
