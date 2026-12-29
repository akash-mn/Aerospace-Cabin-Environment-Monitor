"use client";
import { useEffect, useState } from "react";
import { Database, Download } from "lucide-react";

const help: Record<string, string> = {
  ca_required: "The Aiven CA certificate is missing.",
  certificate: "Check the Aiven CA certificate.",
  database_auth: "PostgreSQL rejected the database credentials.",
  database_permissions: "Check the PostgreSQL role and table permissions.",
  database_url: "Check the PostgreSQL connection URL.",
  database_network: "The server can’t reach PostgreSQL.",
  connection_limit: "PostgreSQL is at its connection limit.",
  schema: "Check the PostgreSQL table and indexes.",
};

export function SensorArchive() {
  const [days, setDays] = useState("1");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [status, setStatus] = useState("");
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function update() {
      let retry = 60000;
      try {
        const res = await fetch("/api/archive", {
          cache: "no-store",
          signal: controller.signal,
        });
        const { error, issue, pending } = await res.json();
        if (controller.signal.aborted) return;
        const onlyQueue = Boolean(issue && pending > 0);
        setQueued(onlyQueue);
        if (!res.ok || issue) {
          retry = 20000;
          setStatus(
            (help[error ?? issue] ??
              "Archive sync is delayed. Retrying automatically.") +
              (onlyQueue ? " Only queued sensor readings are available." : "") +
              (pending >= 10000 ? " The queue is full." : ""),
          );
        } else if (pending > 0) {
          retry = 10000;
          setStatus(
            pending >= 10000
              ? "Archive buffer full. Some readings may be missing."
              : "Syncing saved readings. Downloads may be incomplete.",
          );
        } else setStatus("");
      } catch {
        retry = 20000;
        if (!controller.signal.aborted)
          setStatus("Can’t check the archive. Retrying automatically.");
      }
      if (!controller.signal.aborted) timer = setTimeout(update, retry);
    }
    void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    setResult("");
  }, [queued]);

  async function download() {
    setBusy(true);
    setResult("");
    try {
      const res = await fetch(
        "/api/archive?days=" + days + (queued ? "&pending=1" : ""),
        {
          cache: "no-store",
        },
      );
      if (res.status === 204)
        return setResult(
          queued
            ? "No queued sensor readings in this period."
            : "No sensor readings were saved in this period.",
        );
      if (res.status === 429)
        return setResult("Please wait a minute before downloading again.");
      if (!res.ok || !res.headers.get("content-type")?.startsWith("text/csv"))
        throw Error();
      const file = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download =
        (queued ? "AeroSense-queued-" : "AeroSense-sensors-") + days + "d.csv";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch {
      setResult("Couldn’t download the archive. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="aero mt-5" aria-label="Sensor archive">
      <div className="liquid-glass panel">
        <div className="row">
          <h2>
            <Database /> Sensor archive
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Download period"
              value={days}
              disabled={busy}
              onChange={(e) => {
                setDays(e.target.value);
                setResult("");
              }}
            >
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? "Last 24 hours" : "Last " + d + " days"}
                </option>
              ))}
            </select>
            <button
              className="btn"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download />{" "}
              {busy
                ? "Preparing CSV…"
                : queued
                  ? "Download queued CSV"
                  : "Download CSV"}
            </button>
          </div>
        </div>
        {status && <p role="status">{status}</p>}
        {result && <p role="status">{result}</p>}
      </div>
    </section>
  );
}
