import type { Limits, Point } from "./types";
import type { Analysis } from "./analysis";

export const channels = ["Front", "Mid", "Rear A", "Rear B"] as const;
export type Reading = {
  t: number;
  temp: number | null;
  hum: number | null;
  dew: number | null;
};
export type TileValue = {
  label: string;
  value: string;
  unit: string;
  range: string;
  bad: boolean;
};
export type CabinStatus = {
  alert: boolean;
  code: string;
  title: string;
  detail: string;
  tiles?: TileValue[];
};
export const outOfRange = (v: number | null, min: number, max: number) =>
  v !== null && (v < min || v > max);
export const fmtTime = (t: number) =>
  new Date(t).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
export function sample(point: Point, index: number): Reading {
  const q = point.probes[index];
  return {
    t: point.t,
    temp: q?.temp ?? null,
    hum: q?.hum ?? null,
    dew: q?.dew ?? null,
  };
}
export function readingTiles(q: Reading, l: Limits): TileValue[] {
  return [
    {
      label: "Temperature",
      value: q.temp?.toFixed(1) ?? "—",
      unit: "°C",
      range: l.minC + "–" + l.maxC + " °C",
      bad: outOfRange(q.temp, l.minC, l.maxC),
    },
    {
      label: "Humidity",
      value: q.hum?.toFixed(1) ?? "—",
      unit: "%",
      range: l.minRH + "–" + l.maxRH + " %",
      bad: outOfRange(q.hum, l.minRH, l.maxRH),
    },
  ];
}
// Every raw channel can alert, including a rear channel whose peer is unavailable.
export function excursion(p: Point): CabinStatus | null {
  const l = p.limits;
  for (const key of ["temp", "hum"] as const) {
    for (const [i, q] of p.probes.entries()) {
      if (!q) continue;
      const temp = key === "temp",
        min = temp ? l.minC : l.minRH,
        max = temp ? l.maxC : l.maxRH;
      const x = q[key];
      if (!outOfRange(x, min, max)) continue;
      const high = x > max,
        unit = temp ? "°C" : "%";
      const title = temp
        ? high
          ? "Cabin is too hot"
          : "Cabin is too cold"
        : high
          ? "Humidity is too high"
          : "Air is too dry";
      const detail =
        (p.legacy ? "" : channels[i] + " · ") +
        x.toFixed(1) +
        " " +
        unit +
        " is " +
        (high ? "above" : "below") +
        " the " +
        (high ? max : min) +
        " " +
        unit +
        " limit.";
      return {
        alert: true,
        code: [i, key, high ? "HIGH" : "LOW"].join(":"),
        title,
        detail,
        tiles: readingTiles(sample(p, i), l),
      };
    }
  }
  return null;
}
export function describe(a: Analysis): CabinStatus {
  const { p, d } = a;
  const alarm = excursion(p);
  if (alarm) return alarm;
  if (d.margin != null && d.margin <= 0 && p.surface != null) {
    return {
      alert: true,
      code: "DEW",
      title: "Condensation possible",
      detail:
        "Rear surface margin is " +
        d.margin.toFixed(1) +
        " °C. Check the surface temperature and dew point.",
      tiles: [
        {
          label: "Surface",
          value: p.surface.toFixed(1),
          unit: "°C",
          range: "Above dew point",
          bad: true,
        },
        {
          label: "Dew margin",
          value: d.margin.toFixed(1),
          unit: "°C",
          range: "≥ 2 °C",
          bad: true,
        },
      ],
    };
  }
  if (d.issues.length || a.open || a.watch || a.trend.spike)
    return {
      alert: false,
      code: "REVIEW",
      title: d.issues[0] ?? a.title,
      detail: a.advice,
    };
  if (p.board && p.board.status !== "IN DEMO BAND")
    return {
      alert: false,
      code: "REVIEW",
      title: "Review the ESP32 status",
      detail: p.board.status,
    };
  return {
    alert: false,
    code: "NOMINAL",
    title: p.legacy
      ? "Front cabin is in range"
      : "All cabin parameters are nominal",
    detail: "Temperature and humidity are inside the project range.",
  };
}
