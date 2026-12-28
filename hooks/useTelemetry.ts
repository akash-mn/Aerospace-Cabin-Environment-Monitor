"use client";
import { useEffect, useState, useRef } from "react";
import type { Point } from "@/lib/types";

export type Config = {
  enabled: boolean;
  publicRead: boolean;
  reader: boolean;
  archive: boolean;
  copilot: boolean;
};
export function useTelemetry(token: string) {
  const [config, setConfig] = useState<Config>();
  const [state, setState] = useState("Connecting");
  const [pending, setPending] = useState(0);
  const [points, setPoints] = useState<Point[]>([]);
  const [tick, setTick] = useState(0);
  const last = useRef(0);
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
        if (!stopped) setConfig(value);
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
    if (!config.publicRead && !config.reader) {
      setState("Reader access unconfigured");
      return;
    }
    if (!config.publicRead && !token) {
      setState("Reader token required");
      return;
    }
    let stop = false,
      attempt = 0,
      timer: ReturnType<typeof setTimeout>,
      socket: WebSocket;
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
        if (!stop) ws.send(JSON.stringify({ type: "subscribe", token }));
      };
      ws.onmessage = (e) => {
        clearTimeout(timeout);
        if (stop) return;
        if (e.data === "AUTH_ERROR") {
          setState("Reader token rejected");
          return;
        }
        try {
          const msg = JSON.parse(e.data);
          const readings: Point[] =
            msg.type === "snapshot"
              ? msg.readings
              : msg.type === "reading"
                ? [msg.reading]
                : [];
          if (!readings.length) {
            setPoints([]);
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
          last.current =
            Date.now() - Math.max(0, (msg.serverTime ?? Date.now()) - newest.t);
          setTick(Date.now());
          setPoints((old) => {
            const rows =
              msg.type === "snapshot" ? readings : [...old, ...readings];
            const run = rows.filter((x) => x.session === newest.session);
            return Array.from(
              new Map(run.map((row) => [row.id, row])).values(),
            ).slice(-600);
          });
          setPending(msg.backlog ?? 0);
          setState("Connected");
        } catch {
          ws.close();
        }
      };
      ws.onclose = (e) => {
        clearTimeout(timeout);
        if (stop) return;
        if (e.code === 1008) {
          setState("Reader token rejected");
          return;
        }
        setState("Disconnected");
        timer = setTimeout(connect, Math.min(15000, 1000 * 2 ** attempt++));
      };
    }
    connect();
    const interval = setInterval(() => setTick(Date.now()), 1000);
    return () => {
      stop = true;
      clearTimeout(timer);
      clearInterval(interval);
      socket?.close();
    };
  }, [config, token]);
  return {
    config,
    state:
      state === "Connected" && tick - last.current > 6500
        ? "Stale data"
        : state,
    pending,
    points,
  };
}
