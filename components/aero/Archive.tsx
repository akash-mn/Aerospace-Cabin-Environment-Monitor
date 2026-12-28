"use client";
import { useState, useEffect, useMemo } from "react";
import { Database, ArrowRight } from "lucide-react";
import {
  modeNames,
  clock,
  type Mode,
  type Point,
  type RunSummary,
} from "@/lib/types";
import { analyze } from "@/lib/analysis";
import { Sensors, Events, Performance } from "./Diagnostics";
import { Trends } from "./Trends";
import { Downloads } from "./Downloads";

function Archive({
  token,
  onOpen,
  ready,
}: {
  token: string;
  onOpen: (points: Point[]) => void;
  ready?: boolean;
}) {
  const [runs, setRuns] = useState<RunSummary[]>([]),
    [message, setMessage] = useState("Loading archive…"),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ready) {
      setMessage("PostgreSQL archive is not configured.");
      return;
    }
    const abort = new AbortController();
    fetch("/api/history", {
      headers: { Authorization: "Bearer " + token },
      signal: abort.signal,
    })
      .then(async (r) => {
        if (!r.ok) {
          setMessage(
            r.status === 401
              ? "Enter your read-only token above."
              : "Archive unavailable. Check PostgreSQL and the migration.",
          );
          return;
        }
        const rows = await r.json();
        setRuns(rows);
        setMessage(rows.length ? "" : "No device sessions recorded yet.");
      })
      .catch(() => {
        if (!abort.signal.aborted) setMessage("Could not load sessions.");
      });
    return () => abort.abort();
  }, [token, ready]);
  async function open(run: RunSummary) {
    setBusy(true);
    try {
      const all: Point[] = [];
      const offset = Math.max(0, run.count - 10000);
      for (let i = offset; i < run.count; i += 500) {
        setMessage(
          "Loading " +
            Math.min(i + 500 - offset, run.count - offset) +
            " samples…",
        );
        const res = await fetch(
          "/api/history?session=" +
            encodeURIComponent(run.session) +
            "&offset=" +
            i,
          { headers: { Authorization: "Bearer " + token } },
        );
        if (!res.ok) throw Error();
        all.push(...(await res.json()));
      }
      if (!all.length) throw Error();
      onOpen(all);
    } catch {
      setMessage("Could not read that session. Please retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>Latest 100 runs · up to 10,000 recent samples per replay.</p>
      {message && <p>{message}</p>}
      {runs.map((r) => (
        <button
          className="archiveRun"
          key={r.session}
          disabled={busy}
          onClick={() => open(r)}
        >
          <Database />
          <span>
            {modeNames[r.mode as Mode]} · {r.count} samples
            <small>{new Date(r.start).toLocaleString()}</small>
          </span>
          <ArrowRight />
        </button>
      ))}
    </>
  );
}

export function History({ token }: { token: string }) {
  const [points, change] = useState<Point[]>([]);
  const [count, seek] = useState(0);
  const a = useMemo(
    () => (points.length && count ? analyze(points.slice(0, count)) : null),
    [points, count],
  );
  return (
    <div className="liquid-glass panel history">
      <h2>
        <Database />
        Recorded ESP32 runs
      </h2>
      {!a ? (
        <Archive
          token={token}
          ready
          onOpen={(data) => {
            change(data);
            seek(data.length);
          }}
        />
      ) : (
        <>
          <div className="row">
            <b>
              Archive · {new Date(a.p.t).toLocaleString()} ·{" "}
              {modeNames[a.p.mode]}
            </b>
            <button className="btn" onClick={() => change([])}>
              Back to runs
            </button>
          </div>
          <p>
            Recorded data · {clock(a.p.sec)} elapsed · {count} of{" "}
            {points.length} samples
          </p>
          <input
            className="w-full accent-white"
            type="range"
            min={1}
            max={points.length}
            value={count}
            onChange={(e) => seek(+e.target.value)}
            aria-label="Recorded sample"
          />
          <Downloads a={a} source="Archive" />
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <Sensors a={a} f={false} />
            <Trends a={a} zone={a.p.legacy ? 0 : 2} f={false} stale={false} />
            <Events a={a} />
            <Performance a={a} />
          </div>
        </>
      )}
    </div>
  );
}
