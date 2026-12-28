import { z } from "zod";
import { modes, phases, limits, type Point, type Phase } from "../types";

const n = (lo: number, hi: number) => z.number().min(lo).max(hi);
const uint = z.int().nonnegative().max(4294967295),
  stamp = uint.nullable();
const reading = {
  temp: n(-40, 80),
  hum: n(0, 100),
  dew: n(-170, 80).nullable(),
};
const sensor = z
  .strictObject(reading)
  .refine((p) => (p.hum === 0) === (p.dew === null));
const probe = z
  .union([
    sensor,
    z.strictObject({ temp: z.null(), hum: z.null(), dew: z.null() }),
  ])
  .transform((p) => (p.temp === null ? null : p));
const f = z.boolean();
const lim = z.strictObject({
  minC: n(-40, 80),
  maxC: n(-40, 80),
  minRH: n(0, 100),
  maxRH: n(0, 100),
  minFt: n(-3000, 35000),
  maxFt: n(-3000, 35000),
  targetC: n(-40, 80),
});
export const frame = z
  .strictObject({
    type: z.literal("telemetry"),
    v: z.literal(2),
    temp: reading.temp.nullable(),
    hum: reading.hum.nullable(),
    dew: reading.dew,
    device: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/),
    boot: z.string().regex(/^[a-f0-9]{16}$/),
    seq: uint,
    uptimeMs: uint,
    run: uint,
    mode: z.enum(modes),
    phase: z.enum(phases),
    simS: uint,
    status: z.string().regex(/^[A-Z0-9 +_]{1,32}$/),
    limits: lim,
    probes: z.strictObject({
      front: probe,
      mid: probe,
      rearA: probe,
      rearB: probe,
    }),
    pressurePa: n(30000, 110000).nullable(),
    cabinAltitudeFt: n(-3000, 35000).nullable(),
    surfaceC: n(0, 40),
    marginC: n(-80, 210).nullable(),
    flags: z.strictObject({
      high: f,
      low: f,
      rh: f,
      pressure: f,
      missing: f,
      splitC: f,
      splitRH: f,
      stale: f,
    }),
    rear: z.strictObject({
      state: z.enum([
        "STALE",
        "MISSING",
        "DISAGREE",
        "ACTIVE",
        "PENDING",
        "CHECK",
        "WATCH",
        "BELOW_OR_AT_TARGET",
      ]),
      eventOpen: f,
      rateCMin: n(-60, 60).nullable(),
      etaS: stamp,
      peakC: n(-40, 80).nullable(),
      watchAtS: stamp,
      highAtS: stamp,
      confirmedAtS: stamp,
      clearedAtS: stamp,
      aboveS: uint,
      unknownS: uint,
      coolAtS: stamp,
      recoveryS: stamp,
      recoveryGap: f,
    }),
    hotTrimDeg: n(0, 90),
    pidClosedLoop: f,
    heatLoad: f,
    sdReady: f,
    pwmReady: f,
  })
  .refine(
    (v) =>
      v.temp === (v.probes.front?.temp ?? null) &&
      v.hum === (v.probes.front?.hum ?? null) &&
      v.dew === (v.probes.front?.dew ?? null) &&
      v.limits.minC < v.limits.maxC &&
      v.limits.minRH < v.limits.maxRH &&
      v.limits.minFt < v.limits.maxFt,
  );
const single = z
  .strictObject({ type: z.literal("telemetry"), ...reading })
  .refine((p) => (p.hum === 0) === (p.dew === null));
export function decode(
  input: unknown,
  version: 1 | 2,
  t: number,
  legacySession: string,
  start: number,
): Point | null {
  if (version === 1) {
    const data = single.safeParse(input);
    if (!data.success) return null;
    const { temp, hum, dew } = data.data;
    const phase: Phase = "GROUND";
    return {
      id: legacySession + ":" + t,
      session: legacySession,
      t,
      sec: Math.round((t - start) / 1000),
      mode: "sensors",
      phase,
      limits: limits(phase),
      probes: [{ temp, hum, dew }, null, null, null],
      pressure: null,
      surface: null,
      trim: null,
      legacy: true,
    };
  }
  const res = frame.safeParse(input);
  if (!res.success) return null;
  const d = res.data,
    session = [d.device, d.boot, d.run].join(":");
  return {
    id: session + ":" + d.seq,
    session,
    t,
    sec: d.simS,
    mode: d.mode,
    phase: d.phase,
    limits: d.limits,
    probes: [d.probes.front, d.probes.mid, d.probes.rearA, d.probes.rearB],
    pressure: d.pressurePa,
    surface: d.surfaceC,
    trim: d.hotTrimDeg,
    board: {
      device: d.device,
      boot: d.boot,
      seq: d.seq,
      uptimeMs: d.uptimeMs,
      run: d.run,
      status: d.status,
      flags: d.flags,
      marginC: d.marginC,
      cabinAltitudeFt: d.cabinAltitudeFt,
      pidClosedLoop: d.pidClosedLoop,
    },
    edge: d.rear,
    sd: d.sdReady,
    pwm: d.pwmReady,
    load: d.heatLoad,
  };
}
