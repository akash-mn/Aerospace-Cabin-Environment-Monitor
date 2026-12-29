export const SERIAL_TEST_DEVICE = "serial-aerosense-01";
export const phases = [
  "GROUND",
  "BOARD",
  "CLIMB",
  "CRUISE",
  "DESCENT",
] as const;
export type Phase = (typeof phases)[number];
export const boardModes = [
  "sensors",
  "ramp",
  "drift",
  "common",
  "gap",
  "spike",
  "pid",
] as const;
export const modes = [...boardModes, "moisture", "dry", "steady"] as const;
export type Mode = (typeof modes)[number];
export type Zone = 0 | 1 | 2;
export const names = ["Front", "Mid", "Rear"] as const;
export const zones = [0, 1, 2] as const;
export type Probe = { temp: number; hum: number; dew: number | null };
export type Limits = {
  minC: number;
  maxC: number;
  minRH: number;
  maxRH: number;
  minFt: number;
  maxFt: number;
  targetC: number;
};
export function limits(phase: Phase): Limits {
  const [minC, maxC, minRH, maxRH, minFt, maxFt] = {
    GROUND: [18, 24, 15, 60, -1500, 5000],
    BOARD: [18, 25, 15, 65, -1500, 5000],
    CLIMB: [18, 24, 10, 60, -1500, 8500],
    CRUISE: [19, 24, 5, 45, 3000, 8500],
    DESCENT: [18, 24, 10, 60, -1500, 8500],
  }[phase];
  return { minC, maxC, minRH, maxRH, minFt, maxFt, targetC: 22 };
}
export type Rear = {
  state: string;
  eventOpen: boolean;
  rateCMin: number | null;
  etaS: number | null;
  peakC: number | null;
  watchAtS: number | null;
  highAtS: number | null;
  confirmedAtS: number | null;
  clearedAtS: number | null;
  aboveS: number;
  unknownS: number;
  coolAtS: number | null;
  recoveryS: number | null;
  recoveryGap: boolean;
};
export type Board = {
  device: string;
  boot: string;
  seq: number;
  uptimeMs: number;
  run: number;
  status: string;
  marginC: number | null;
  cabinAltitudeFt: number | null;
  pidClosedLoop: boolean;
  flags: {
    high: boolean;
    low: boolean;
    rh: boolean;
    pressure: boolean;
    missing: boolean;
    splitC: boolean;
    splitRH: boolean;
    stale: boolean;
  };
};
export type Point = {
  board?: Board;
  id: string;
  session: string;
  t: number;
  sec: number;
  mode: Mode;
  phase: Phase;
  limits: Limits;
  probes: (Probe | null)[];
  pressure: number | null;
  surface: number | null;
  trim: number | null;
  edge?: Rear;
  sd?: boolean;
  pwm?: boolean;
  load?: boolean;
  legacy?: boolean;
};
export type RunSummary = {
  session: string;
  mode: string;
  start: number;
  end: number;
  count: number;
};
export const clamp = (x: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, x));
export const round = (x: number, d = 1) => Number(x.toFixed(d));
export function dew(temp: number, hum: number) {
  if (hum <= 0 || hum > 100) return null;
  const a = Math.log(hum / 100) + (17.625 * temp) / (243.04 + temp);
  return round((243.04 * a) / (17.625 - a), 2);
}
export function altitude(pa: number | null) {
  return pa === null
    ? null
    : Math.round(145366.45 * (1 - (pa / 101325) ** 0.190284));
}
export function clock(s: number) {
  return [Math.floor(s / 60), Math.floor(s % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
export const modeNames: Record<Mode, string> = {
  ramp: "Heat ramp",
  sensors: "DHT22 probes",
  drift: "Probe drift",
  gap: "Signal loss",
  spike: "Transient spike",
  common: "Shared bias",
  pid: "Trim control",
  moisture: "Dew risk",
  dry: "Dry air",
  steady: "Steady cabin",
};
export const phaseNames: Record<Phase, string> = {
  GROUND: "Ground",
  BOARD: "Boarding",
  CLIMB: "Climb",
  CRUISE: "Cruise",
  DESCENT: "Descent",
};
