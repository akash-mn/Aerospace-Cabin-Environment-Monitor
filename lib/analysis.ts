import {
  altitude,
  clamp,
  round,
  type Point,
  type Probe,
  type Zone,
  zones,
  names,
} from "./types";
export type Tone = "normal" | "watch" | "alarm" | "unknown" | "cool";
export const colors = {
  normal: "#6ee7a0",
  watch: "#ffd36b",
  alarm: "#ff6b72",
  unknown: "#dfe7ef",
  cool: "#9fd8ff",
};
export function inspect(p: Point) {
  const [front, mid, a, b] = p.probes,
    l = p.limits;
  const split =
    !!p.board?.flags.splitC || (!!a && !!b && Math.abs(a.temp - b.temp) > 2.5);
  const rhSplit =
    !!p.board?.flags.splitRH || (!!a && !!b && Math.abs(a.hum - b.hum) > 10);
  const pair = a && b && !split && !p.board?.flags.stale;
  const rear = pair
    ? {
        temp: (a.temp + b.temp) / 2,
        hum: rhSplit ? null : (a.hum + b.hum) / 2,
        dew:
          rhSplit || a.dew === null || b.dew === null
            ? null
            : Math.max(a.dew, b.dew),
      }
    : null;
  const margin =
    p.surface != null && rear?.dew != null
      ? p.board
        ? p.board.marginC
        : round(p.surface - rear.dew, 2)
      : null;
  const avg = rear && front ? (rear.temp + front.temp) / 2 : null;
  const alt = p.board ? p.board.cabinAltitudeFt : altitude(p.pressure);
  const altBad = p.board
    ? p.board.flags.pressure
    : alt != null && (alt > l.maxFt || alt < l.minFt);
  const values = [front, mid, rear];
  const missing = p.legacy
    ? !front
    : !!p.board?.flags.missing ||
      !!p.board?.flags.stale ||
      p.probes.some((x) => !x);
  const level = (q: Probe | null): Tone =>
    !q
      ? "unknown"
      : q.temp > l.maxC || q.hum > l.maxRH
        ? "alarm"
        : q.temp < l.minC || q.hum < l.minRH
          ? "cool"
          : "normal";
  const issues: string[] = [];
  const tones: Tone[] = zones.map((z) => {
    const probes = z === 2 ? [a, b] : [p.probes[z]];
    const hi = probes.some((v) => v && v.temp > l.maxC),
      lo = probes.some((v) => v && v.temp < l.minC);
    const wet = probes.some((v) => v && v.hum > l.maxRH),
      dry = probes.some((v) => v && v.hum < l.minRH);
    if (hi) issues.push(names[z] + " cabin above " + l.maxC + "°C");
    if (lo) issues.push(names[z] + " cabin below " + l.minC + "°C");
    if (wet || dry)
      issues.push(names[z] + (wet ? " humidity high" : " humidity low"));
    if (hi || wet) return "alarm";
    if (lo || dry) return "cool";
    if (z === 2 && (split || rhSplit || !a || !b || p.board?.flags.stale))
      return "unknown";
    return level(probes[0]);
  });
  if (split || rhSplit) issues.push("Rear probes disagree");
  if (missing)
    issues.push(
      p.board?.flags.stale ? "Rear probes stale" : "Probe data missing",
    );
  if (altBad) issues.push("Cabin altitude outside phase band");
  if (margin != null && margin < 2)
    issues.push(margin <= 0 ? "Condensation possible" : "Low dew margin");
  if (!p.legacy && margin == null && !missing && !split && !rhSplit)
    issues.push("Dew margin unavailable");
  if (!p.legacy && p.pressure == null) issues.push("Pressure unavailable");
  return { values, avg, alt, margin, split, rhSplit, missing, tones, issues };
}
type D = ReturnType<typeof inspect>;
export type Item = { point: Point; d: D };
export type EventEntry = { sec: number; text: string; tone: Tone };
function forecast(items: Item[], zone: Zone) {
  let level = 0,
    b = 0,
    prev = 0,
    start = 0,
    count = 0,
    spike = false,
    zScore = 0;
  let firstWatch: number | null = null;
  const residuals: number[] = [];
  for (const { point: p, d } of items.slice(-601)) {
    const x = d.values[zone]?.temp,
      dt = (p.sec - prev) / 60;
    if (x == null) {
      count = 0;
      residuals.length = 0;
      continue;
    }
    if (!count || dt <= 0 || dt > 1 || (p.mode === "sensors" && dt > 0.1)) {
      prev = p.sec;
      start = prev;
      count = 1;
      level = x;
      b = 0;
      spike = false;
      zScore = 0;
      residuals.length = 0;
      continue;
    }
    const before = level + b * dt,
      delta = x - before;
    const mean =
      residuals.reduce((a, v) => a + v, 0) / Math.max(residuals.length, 1);
    const sigma = Math.max(
      0.08,
      Math.sqrt(
        residuals.reduce((a, v) => a + (v - mean) ** 2, 0) /
          Math.max(residuals.length, 1),
      ),
    );
    zScore = residuals.length >= 4 ? (delta - mean) / sigma : 0;
    // Keep the raw excursion visible. Only the trend estimator rejects isolated jumps.
    if (Math.abs(delta) > Math.max(1, dt * 2) && !spike) {
      spike = true;
      continue;
    }
    if (spike && Math.abs(delta) > 1) {
      count = 1;
      b = 0;
      start = p.sec;
      level = x;
      prev = p.sec;
      residuals.length = 0;
      spike = false;
      continue;
    }
    spike = false;
    const alpha = 1 - Math.exp(-dt / 0.38),
      beta = 1 - Math.exp(-dt / 0.64);
    const next = count === 1 ? x : before + alpha * delta;
    b = clamp(
      count === 1
        ? (x - level) / dt
        : (beta * (next - level)) / dt + (1 - beta) * b,
      -2,
      2,
    );
    residuals.push(delta);
    if (residuals.length > 30) residuals.shift();
    level = next;
    prev = p.sec;
    count++;
    if (
      firstWatch === null &&
      zone === 2 &&
      !p.edge &&
      !d.issues.length &&
      prev - start >= 120 &&
      count >= 5 &&
      x < p.limits.maxC
    ) {
      const slope = round(Math.abs(b) > 0.15 ? Math.round(b * 20) / 20 : b, 2);
      if (slope >= 0.1 && Math.round((60 * (p.limits.maxC - x)) / slope) <= 180)
        firstWatch = p.sec;
    }
  }
  const ok = prev - start >= 120 && count >= 5 && !spike;
  const last = items.at(-1)!,
    x = last.d.values[zone]?.temp;
  let rate = ok
    ? round(Math.abs(b) > 0.15 ? Math.round(b * 20) / 20 : b, 2)
    : null;
  const edge = zone === 2 ? last.point.edge : undefined;
  if (edge)
    rate = x != null && !spike && edge.state !== "STALE" ? edge.rateCMin : null;
  const target = last.point.limits.maxC;
  const eta =
    x != null && rate != null && rate >= 0.1 && x < target
      ? Math.round((60 * (target - x)) / rate)
      : null;
  return {
    rate,
    firstWatch: edge ? edge.watchAtS : firstWatch,
    eta:
      edge && rate != null ? edge.etaS : eta != null && eta <= 600 ? eta : null,
    spike,
    zScore: count >= 5 ? round(zScore) : null,
    at: (m: number) =>
      x != null && rate != null ? round(x + m * rate, 2) : null,
  };
}
export function analyze(points: Point[], cooling?: number) {
  const items = points.map((point) => ({ point, d: inspect(point) }));
  const { point: p, d } = items.at(-1)!;
  const events: EventEntry[] = [];
  let open = false,
    high: number | null = null,
    clear: number | null = null,
    confirmed: number | null = null,
    cleared: number | null = null,
    peak: number | null = null,
    above = 0,
    unknown = 0,
    returned: number | null = null,
    gap = false;
  const cool = p.edge ? p.edge.coolAtS : (cooling ?? null);
  let previous: string[] = [];
  const add = (sec: number, text: string, tone: Tone) =>
    events.push({ sec, text, tone });
  for (let i = 0; i < items.length; i++) {
    const { point: q, d: s } = items[i],
      v = s.values[2],
      hi = q.limits.maxC,
      sec = q.sec;
    const duration = (items[i + 1]?.point.sec ?? sec) - sec;
    const unsafeGap =
      duration > (q.mode === "sensors" || q.mode === "pid" ? 5 : 35);
    const both = v && Math.min(q.probes[2]!.temp, q.probes[3]!.temp) > hi;
    const max = v ? Math.max(q.probes[2]!.temp, q.probes[3]!.temp) : null;
    for (const x of s.issues) if (!previous.includes(x)) add(sec, x, "alarm");
    for (const x of previous)
      if (!s.issues.includes(x) && !s.missing && !s.split && !s.rhSplit)
        add(sec, "Cleared · " + x, "normal");
    previous = s.issues;
    if (v) peak = Math.max(peak ?? -Infinity, v.temp);
    if (!v || unsafeGap) {
      unknown += duration;
      high = clear = null;
    } else {
      if (both) above += duration;
      high = both ? (high ?? sec) : null;
      clear = max != null && max <= hi - 0.5 ? (clear ?? sec) : null;
      if (!open && high != null && sec - high >= 30) {
        open = true;
        confirmed ??= sec;
        if (!p.edge) add(sec, "Rear heat confirmed", "alarm");
      }
      if (open && clear != null && sec - clear >= 30) {
        open = false;
        cleared ??= sec;
        if (!p.edge) add(sec, "Rear temperature recovered", "normal");
      }
    }
    if (cool != null && cool <= sec && returned == null) {
      if (!v || unsafeGap) gap = true;
      if (
        !gap &&
        max != null &&
        max <= hi &&
        confirmed != null &&
        confirmed <= cool
      )
        returned = sec - cool;
    }
  }
  if (p.edge) {
    const e = p.edge;
    open = e.eventOpen;
    confirmed = e.confirmedAtS;
    cleared = e.clearedAtS;
    above = e.aboveS;
    unknown = e.unknownS;
    returned = e.recoveryS;
    gap = e.recoveryGap;
    peak = e.peakC;
    if (confirmed != null) add(confirmed, "Rear heat confirmed", "alarm");
    if (cleared != null) add(cleared, "Rear temperature recovered", "normal");
  }
  if (cool != null && cool <= p.sec) add(cool, "Cooling marker", "cool");
  const trends = zones.map((z) => forecast(items, z));
  const trend = trends[2];
  const watch = trend.eta != null && trend.eta <= 180 && !d.issues.length;
  const tones = [...d.tones];
  if (watch) tones[2] = "watch";
  if (open && tones[2] === "normal") tones[2] = "watch";
  if (d.margin != null && d.margin < 2 && tones[2] === "normal")
    tones[2] = d.margin <= 0 ? "alarm" : "watch";
  if (trend.spike) add(p.sec, "Rear transient · forecast held", "watch");
  if (trend.firstWatch != null || watch)
    add(trend.firstWatch ?? p.sec, "Rear trend approaching target", "watch");
  events.sort((a, b) => b.sec - a.sec);
  const score =
    d.missing || d.split || d.rhSplit || p.legacy
      ? null
      : clamp(
          100 -
            d.issues.length * 18 -
            (watch ? 8 : 0) -
            (open ? 15 : 0) -
            (trend.spike ? 10 : 0),
          0,
          100,
        );
  const title =
    (d.missing
      ? "Probe data missing"
      : d.split || d.rhSplit
        ? "Rear probes disagree"
        : d.issues[0]) ??
    (open
      ? "Rear cabin recovering"
      : trend.spike
        ? "Rear transient"
        : watch
          ? "Rear cabin warming"
          : p.legacy
            ? "Front probe only"
            : "Within project limits");
  const advice =
    d.split || d.rhSplit
      ? "Compare both rear probes before using their average. Neither channel can identify the faulty probe."
      : d.missing
        ? "Restore missing readings before assessing the rear trend."
        : d.margin != null && d.margin < 2
          ? "Check the simulated surface temperature and local dew point. Moisture is unconfirmed."
          : d.issues.length
            ? "Review individual channels and phase targets. Record cooling onset and time the return to band."
            : watch
              ? "Check the rear zone before it reaches the upper target. The front reading can mask local warming."
              : open
                ? "Wait for both rear probes to stay below the reset threshold for 30 seconds."
                : "Continue monitoring each zone for divergence.";
  return {
    p,
    d,
    trends,
    trend,
    items,
    tones,
    events,
    watch,
    open,
    confirmed,
    cleared,
    above,
    unknown,
    returned,
    gap,
    peak,
    score,
    title,
    advice,
  };
}
export type Analysis = ReturnType<typeof analyze>;
