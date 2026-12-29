import type { Item } from "./analysis";
function csvCell(v: unknown) {
  if (v == null) return "";
  const s = (typeof v === "string" && /^[=+@-]/.test(v) ? "'" : "") + String(v);
  return '"' + s.replaceAll('"', '""') + '"';
}
const keys = ["front", "mid", "rear_a", "rear_b"].flatMap((n) =>
  ["c", "rh", "dew_c"].map((k) => n + "_" + k),
);
export const csvHeader =
  [
    "source",
    "session",
    "sample_id",
    "received_utc",
    "seconds",
    "phase",
    "mode",
    ...keys,
    "front_rear_mean_c",
    "pressure_pa",
    "cabin_alt_ft",
    "wall_c",
    "margin_c",
    "trim_deg",
    "target_c",
    "min_c",
    "max_c",
    "min_rh",
    "max_rh",
    "temp_split",
    "rh_split",
    "issues",
    "device",
    "run",
    "seq",
    "uptime_ms",
    "status",
    "rear_state",
    "rate_c_min",
    "eta_s",
    "above_s",
    "return_s",
    "sd_ready",
    "pwm_ready",
    "pid_closed",
    "heat_load",
    "rear_stale",
  ]
    .map(csvCell)
    .join(",") + "\r\n";
export function csvRow({ point: p, d }: Item, source: string) {
  return (
    [
      source,
      p.session,
      p.id,
      new Date(p.t).toISOString(),
      p.sec,
      p.phase,
      p.mode,
      ...p.probes.flatMap((q) => [q?.temp, q?.hum, q?.dew]),
      d.avg,
      p.pressure,
      d.alt,
      p.surface,
      d.margin,
      p.trim,
      p.limits.targetC,
      p.limits.minC,
      p.limits.maxC,
      p.limits.minRH,
      p.limits.maxRH,
      d.split,
      d.rhSplit,
      d.issues.join(" | "),
      p.board?.device,
      p.board?.run,
      p.board?.seq,
      p.board?.uptimeMs,
      p.board?.status,
      p.edge?.state,
      p.edge?.rateCMin,
      p.edge?.etaS,
      p.edge?.aboveS,
      p.edge?.recoveryS,
      p.sd,
      p.pwm,
      p.board?.pidClosedLoop,
      p.load,
      p.board?.flags.stale,
    ]
      .map(csvCell)
      .join(",") + "\r\n"
  );
}
