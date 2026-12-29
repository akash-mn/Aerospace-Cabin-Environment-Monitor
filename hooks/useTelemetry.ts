"use client";
import { useEffect, useState } from "react";
import { FRESH_MS } from "@/lib/live";
import type { Point } from "@/lib/types";

export type Config = {
  enabled: boolean;
  history: boolean;
  archive: boolean;
  copilot: boolean;
};
export function useTelemetry() {
  const [config, setConfig] = useState<Config>();
  const [state, setState] = useState("Connecting");
  const [pending, setPending] = useState(0);
  const [points, setPoints] = useState<Point[]>([]);

  useEffect(() => {
    let stopped = false,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const r = await fetch("/api/status", {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw Error();
        const value = await r.json();
        if (!stopped) {
          setConfig(value);
          if (!value.enabled) timer = setTimeout(load, 5000);
        }
      } catch {
        if (!stopped) {
          setState("Status unavailable");
          timer = setTimeout(load, 5000);
        }
      }
    }
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    setPoints([]);
    setPending(0);
    if (!config) return;
    if (!config.enabled) {
      setState("Device feed unconfigured");
      return;
    }
    let stop = false,
      attempt = 0,
      timer: ReturnType<typeof setTimeout>,
      socket: WebSocket,
      freshness: ReturnType<typeof setTimeout>;
    function connect() {
      if (stop) return;
      setState("Connecting");
      const ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/aerosense/ws",
      );
      socket = ws;
      const timeout = setTimeout(() => ws.close(), 12000);
      ws.onopen = () => {
        if (!stop) ws.send(JSON.stringify({ type: "subscribe" }));
      };
      ws.onmessage = (e) => {
        clearTimeout(timeout);
        if (stop) return;
        try {
          const msg = JSON.parse(e.data);
          if (msg.type !== "snapshot" && msg.type !== "reading") throw Error();
          const readings: Point[] =
            msg.type === "snapshot" ? msg.readings : [msg.reading];
          if (!Array.isArray(readings)) throw Error();
          if (!readings.length) {
            // Keep already displayed values labeled stale during reconnects.
            attempt = 0;
            setPending(msg.backlog ?? 0);
            setState("Waiting for readings");
            return;
          }
          attempt = 0;
          const newest = readings.at(-1)!;
          if (
            !Number.isFinite(newest.t) ||
            !Array.isArray(newest.probes) ||
            newest.probes.length !== 4
          )
            throw Error();
          const age = (msg.serverTime ?? Date.now()) - newest.t;
          clearTimeout(freshness);
          if (age >= 0 && age <= FRESH_MS) {
            setState("Connected");
            freshness = setTimeout(
              () => setState("Stale data"),
              FRESH_MS - age,
            );
          } else setState("Stale data");
          setPoints((old) => {
            const rows =
              msg.type === "snapshot" ? readings : [...old, ...readings];
            const run = rows.filter((x) => x.session === newest.session);
            return Array.from(
              new Map(run.map((row) => [row.id, row])).values(),
            ).slice(-600);
          });
          setPending(msg.backlog ?? 0);
        } catch {
          ws.close();
        }
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (stop) return;
        clearTimeout(freshness);
        setState("Disconnected");
        timer = setTimeout(connect, Math.min(15000, 1000 * 2 ** attempt++));
      };
    }
    connect();
    return () => {
      stop = true;
      clearTimeout(timer);
      clearTimeout(freshness);
      socket?.close();
    };
  }, [config]);
  return { config, state, pending, points };
}
