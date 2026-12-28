import { classify } from "@/lib/forest";
import { useState } from "react";
import {
  Activity,
  BrainCircuit,
  Clock3,
  RadioTower,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import { clock, names, type Zone } from "@/lib/types";
import type { Analysis } from "@/lib/analysis";
import { num, degree, timeText } from "./Overview";

export function Rows({ data }: { data: (string | number)[][] }) {
  return (
    <div className="rows">
      {data.map(([k, v]) => (
        <div key={k}>
          <span>{k}</span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}
export function Diagnostics({
  a,
  zone,
  stale,
  f,
  more,
}: {
  a: Analysis;
  zone: Zone;
  stale: boolean;
  f: boolean;
  more?: () => void;
}) {
  const t = a.trends[zone];
  return (
    <section className="liquid-glass panel diagnostics">
      <div className="row">
        <h2>
          <Activity />
          ECS diagnostics
        </h2>
        {more && (
          <button
            className="plain"
            onClick={more}
            aria-label="Open diagnostics"
          >
            <ChevronRight />
          </button>
        )}
      </div>
      <Rows
        data={[
          [
            "Health index",
            stale || a.score == null ? "Unavailable" : a.score + " / 100",
          ],
          [
            names[zone] + " · 5 min forecast",
            stale ? "Paused" : degree(t.at(5), f),
          ],
          [
            names[zone] + " · 10 min forecast",
            stale ? "Paused" : degree(t.at(10), f),
          ],
          ["Time to upper target", stale ? "Paused" : timeText(t.eta)],
          ["Rear hot trim", a.p.trim == null ? "—" : num(a.p.trim, 0) + "°"],
          ["Cooling recovery", a.gap ? "Data gap" : timeText(a.returned)],
        ]}
      />
    </section>
  );
}
export function Sensors({ a, f }: { a: Analysis; f: boolean }) {
  return (
    <section className="liquid-glass panel sensors">
      <h2>
        <RadioTower />
        Sensor channels
      </h2>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Channel</th>
              <th>Temp</th>
              <th>RH</th>
              <th>Dew point</th>
            </tr>
          </thead>
          <tbody>
            {a.p.probes.map((q, i) => (
              <tr key={i}>
                <td>{["Front", "Mid", "Rear A", "Rear B"][i]}</td>
                <td>{degree(q?.temp, f)}</td>
                <td>{q ? num(q.hum) + "%" : "—"}</td>
                <td>{degree(q?.dew, f)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {a.p.legacy
          ? "Single-channel firmware. Only the front reading is available."
          : a.d.split || a.d.rhSplit
            ? "Rear disagreement. Review both probes independently."
            : "The co-located rear probes are checked at 2.5°C and 10 percentage points RH."}
      </p>
    </section>
  );
}
export function Events({ a }: { a: Analysis }) {
  return (
    <section className="liquid-glass panel timeline">
      <div className="row">
        <h2>
          <Clock3 />
          Event log
        </h2>
        <span className="tiny">Elapsed time</span>
      </div>
      {a.d.issues.length > 0 && <p>Active · {a.d.issues.join(" · ")}</p>}
      {a.events.length ? (
        a.events.map((e, i) => (
          <div key={i} className={"event " + e.tone}>
            <code>{clock(e.sec)}</code>
            <i />
            <span>{e.text}</span>
          </div>
        ))
      ) : (
        <p>No events recorded in this window.</p>
      )}
    </section>
  );
}
export function Performance({ a }: { a: Analysis }) {
  const l = a.p.limits;
  return (
    <section className="liquid-glass panel">
      <h2>
        <ShieldCheck />
        Thermal performance
      </h2>
      <Rows
        data={[
          ["Peak rear temperature", degree(a.peak, false)],
          ["Rear time above target", clock(a.above)],
          ["Unverified rear time", clock(a.unknown)],
          [
            "First confirmed high",
            a.confirmed == null ? "—" : clock(a.confirmed),
          ],
          [
            "First confirmed recovery",
            a.cleared == null ? "—" : clock(a.cleared),
          ],
          [
            "Project targets",
            l.minC + "–" + l.maxC + "°C · " + l.minRH + "–" + l.maxRH + "% RH",
          ],
          ["Pressure altitude", l.minFt + " to " + l.maxFt + " ft"],
          ["Hot trim setpoint", degree(l.targetC, false)],
          ["Surface input", degree(a.p.surface, false)],
          ["SD log", a.p.sd == null ? "—" : a.p.sd ? "Ready" : "Unavailable"],
          [
            "Servo PWM",
            a.p.pwm == null ? "—" : a.p.pwm ? "Ready" : "Unavailable",
          ],
        ]}
      />
    </section>
  );
}
export function Copilot({
  a,
  stale,
  token,
  available,
}: {
  a: Analysis;
  stale: boolean;
  token: string;
  available: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{
    id: string;
    text: string;
    sec: number;
  } | null>(null);
  const id = [
    a.p.session,
    a.p.mode,
    a.p.phase,
    a.p.surface,
    a.p.limits.targetC,
    token ? "reader" : "local",
  ].join("/");
  async function explain() {
    setBusy(true);
    try {
      const r = await fetch("/api/ai-diagnose", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({
          phase: a.p.phase,
          mode: a.p.mode,
          rear: a.d.values[2]?.temp ?? null,
          margin: a.d.margin,
          disagreement: a.d.split || a.d.rhSplit,
          rate: a.trend.rate,
          eta: a.trend.eta,
          upper: a.p.limits.maxC,
        }),
      });
      if (!r.ok) throw Error();
      const result = await r.json();
      setNote({
        id,
        sec: a.p.sec,
        text:
          "Gemini · " +
          result.summary +
          " " +
          result.check +
          " Lab note · " +
          result.note,
      });
    } catch {
      setNote({
        id,
        sec: a.p.sec,
        text: "Remote explanation unavailable. Local analysis remains active.",
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="liquid-glass panel advise">
      <div className="row">
        <h2>
          <BrainCircuit />
          Analysis copilot
        </h2>
        <span className="tiny">Local analysis</span>
      </div>
      <h3>{stale ? "Data paused" : a.title}</h3>
      <p>
        {stale
          ? "Wait for a new observation before interpreting this run."
          : a.advice}
      </p>
      {!stale && (
        <Rows
          data={[
            ["Synthetic RF pattern", classify(a) ?? "Needs 2 min at 2 s"],
            ["Rear residual z-score", num(a.trend.zScore)],
            [
              "Rear trend",
              a.trend.rate == null ? "—" : num(a.trend.rate, 2) + " °C/min",
            ],
            [
              "Rear channels",
              a.d.split || a.d.rhSplit
                ? "Disagree"
                : !a.d.values[2]
                  ? "Unavailable"
                  : "Consistent",
            ],
          ]}
        />
      )}
      {available && token && !stale && (
        <button className="btn" disabled={busy} onClick={explain}>
          {busy ? "Analysing…" : "Explain with Gemini"}
        </button>
      )}
      {!stale && note?.id === id && (
        <p>
          Snapshot at {clock(note.sec)} · {note.text}
        </p>
      )}
    </section>
  );
}
