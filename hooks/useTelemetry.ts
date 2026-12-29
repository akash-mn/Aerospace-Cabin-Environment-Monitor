"use client";
import { useEffect, useState } from "react";
import { appendReading, FRESH_MS, liveWindow } from "@/lib/live";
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
    if (!config) return;
    if (!config.enabled) {
      setState("Device feed unconfigured");
      return;
    }
    let stop = false,
      attempt = 0,
      expires = 0,
      timer: ReturnType<typeof setTimeout>,
      socket: WebSocket | undefined,
      freshness: ReturnType<typeof setTimeout>;
    function clear(reason: string) {
      clearTimeout(freshness);
      expires = 0;
      setPoints([]);
      setState(reason);
    }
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
        if (!stop && ws === socket)
          ws.send(JSON.stringify({ type: "subscribe" }));
      };
      ws.onmessage = (e) => {
        clearTimeout(timeout);
        if (stop || socket !== ws) return;
        try {
          const msg = JSON.parse(e.data);
          if (msg.type !== "snapshot" && msg.type !== "reading") throw Error();
          const readings: Point[] =
            msg.type === "snapshot" ? msg.readings : [msg.reading];
          if (!Array.isArray(readings) || !Number.isFinite(msg.serverTime))
            throw Error();
          attempt = 0;
          const [next] = liveWindow(readings, msg.serverTime);
          if (!next) return clear("Waiting for readings");
          if (!Array.isArray(next.probes) || next.probes.length !== 4)
            throw Error();
          const remaining = FRESH_MS - (msg.serverTime - next.t);
          if (remaining <= 0) return clear("Waiting for readings");
          clearTimeout(freshness);
          expires = Date.now() + remaining;
          freshness = setTimeout(
            () => clear("Waiting for readings"),
            remaining,
          );
          setPoints((old) =>
            msg.type === "snapshot" ? [next] : appendReading(old, next),
          );
          setState("Connected");
        } catch {
          clear("Disconnected");
          ws.close();
        }
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (stop || socket !== ws) return;
        clear("Disconnected");
        timer = setTimeout(connect, Math.min(10000, 300 * 2 ** attempt++));
      };
    }
    function resume() {
      if (document.hidden) return;
      if (expires && Date.now() >= expires) clear("Waiting for readings");
      if (!socket || socket.readyState >= WebSocket.CLOSING) {
        clearTimeout(timer);
        connect();
      }
    }
    function offline() {
      clear("Disconnected");
      socket?.close();
    }
    window.addEventListener("offline", offline);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    connect();
    return () => {
      stop = true;
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      clearTimeout(timer);
      clearTimeout(freshness);
      socket?.close();
    };
  }, [config]);
  return { config, state, points };
}
