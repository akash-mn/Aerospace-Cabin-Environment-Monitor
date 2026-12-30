"use client";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import { Activity, ChevronDown } from "lucide-react";
import type { Analysis } from "@/lib/analysis";
import { modeNames, phaseNames, clock, type Zone } from "@/lib/types";
import {
  Sensors,
  Diagnostics,
  Performance,
  Copilot,
  Events,
  Rows,
} from "./Diagnostics";
import { Downloads } from "./Downloads";
import { Trends } from "./Trends";
import { degree } from "./Overview";
const Twin = dynamic(() => import("./Twin"), {
  ssr: false,
  loading: () => (
    <div className="twin liquid-glass grid place-items-center">
      Loading cabin geometry…
    </div>
  ),
});
type Props = {
  a: Analysis;
  stale: boolean;
  channel: number;
  select: (i: number) => void;
  copilot: boolean;
};
const seconds = (n?: number | null) => (n == null ? "—" : n + " s");
export function deviceMode(a: Analysis) {
  return a.p.legacy
    ? "Front probe only"
    : a.p.mode === "sensors"
      ? "DHT22 sensors"
      : "ESP32 test · " + modeNames[a.p.mode];
}
export function LiveCabin({ a, stale, channel, select, copilot }: Props) {
  const { p, d } = a,
    b = p.board;
  const [open, setOpen] = useState(false);
  const zone: Zone = channel === 0 ? 0 : channel === 1 ? 1 : 2;
  const selectZone = useCallback(
    (z: Zone) => select(z === 2 && channel === 3 ? 3 : z),
    [channel, select],
  );
  return (
    <div className="aero mt-4">
      <Twin
        temps={d.values.map((v) => degree(v?.temp, false))}
        tones={stale ? ["unknown", "unknown", "unknown"] : a.tones}
        active={zone}
        select={selectZone}
      />
      <div className="mt-3 grid grid-cols-1 gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-2">
        <Sensors a={a} f={false} />
        <section className="liquid-glass panel" aria-label="ESP32 telemetry">
          <div className="row">
            <h2>
              <Activity />
              ESP32 telemetry
            </h2>
            <span className="tiny">
              {stale ? "Last received" : deviceMode(a)}
            </span>
          </div>
          {p.legacy ? (
            <p>
              Only the front sensor is transmitted on the legacy connection. Use
              the four-probe v2 connection for the remaining channels.
            </p>
          ) : (
            <>
              <p className="break-words font-medium">
                {b?.status ?? a.title} · {phaseNames[p.phase]} · {clock(p.sec)}{" "}
                elapsed
              </p>
              <Rows
                data={[
                  ["Rear state", p.edge?.state?.replaceAll("_", " ") ?? "—"],
                  [
                    "Cabin pressure",
                    p.pressure == null
                      ? "—"
                      : (p.pressure / 1000).toFixed(2) + " kPa",
                  ],
                  [
                    "Cabin altitude",
                    d.alt == null
                      ? "—"
                      : Math.round(d.alt).toLocaleString("en-US") + " ft",
                  ],
                  ["Dew margin", degree(d.margin, false)],
                  ["Hot trim", p.trim == null ? "—" : +p.trim.toFixed(1) + "°"],
                  [
                    "Rear time to target",
                    stale ? "Paused" : seconds(p.edge?.etaS),
                  ],
                  [
                    "Above target / return",
                    seconds(p.edge?.aboveS) +
                      " / " +
                      seconds(p.edge?.recoveryS),
                  ],
                ]}
              />
              {d.issues.length > 0 && <p>{d.issues.join(" · ")}</p>}
              {!stale && (
                <p>
                  {p.mode === "sensors"
                    ? "Blue changes the flight phase. Green selects the next test. " +
                      (p.edge?.coolAtS != null
                        ? "Cooling marked at " + clock(p.edge.coolAtS) + "."
                        : "Yellow marks cooling during a confirmed rear high.")
                    : p.mode === "pid"
                      ? "Heat load " +
                        (p.load ? "on" : "off") +
                        ". Yellow toggles the load. Green returns to sensors."
                      : "Scripted test. Green selects the next test. Blue and yellow are inactive."}
                </p>
              )}
            </>
          )}
        </section>
      </div>
      <div className="row mt-4 gap-3">
        <button
          className="btn"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          Diagnostics &amp; forecasts
          <ChevronDown className={open ? "rotate-180" : ""} />
        </button>
        <Downloads
          a={a}
          source={
            (stale ? "Last received" : "Live Wokwi") + " · " + deviceMode(a)
          }
        />
      </div>
      {open && (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Trends a={a} zone={zone} stale={stale} f={false} />
          <Diagnostics a={a} zone={zone} f={false} stale={stale} />
          {!p.legacy && (
            <>
              <Performance a={a} />
              <Copilot a={a} stale={stale} available={copilot} />
            </>
          )}
          <Events a={a} />
          {b && (
            <section className="liquid-glass panel">
              <h2>Device details</h2>
              <Rows
                data={[
                  ["Device", b.device],
                  ["Run / sequence", b.run + " / " + b.seq],
                  ["Board uptime", clock(Math.floor(b.uptimeMs / 1000))],
                  ["Front and rear mean", degree(d.avg, false)],
                  [
                    "Trim loop",
                    b.pidClosedLoop ? "Closed loop" : "Command only",
                  ],
                  ["Heat load", p.load ? "On" : "Off"],
                  [
                    "Rear samples",
                    b.flags.stale
                      ? "Stale"
                      : d.values[2]
                        ? "Available"
                        : "Unavailable",
                  ],
                ]}
              />
              <p>
                The rear zone combines two co-located probes. A disputed
                temperature is excluded from the mean and forecast. Each raw
                channel can still trigger an alert.
              </p>
              <p>
                Dashed lines are estimates. The index and classifier describe
                project conditions only. The classifier was trained on synthetic
                data.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
