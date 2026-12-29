"use client";
import { useEffect, useState } from "react";
import {
  appendReading,
  DELAYED_MS,
  liveWindow,
  newerReading,
  remainingPresence,
  remainingReconnect,
} from "@/lib/live";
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
      current: Point | undefined,
      expiry: ReturnType<typeof setTimeout>,
      delayed: ReturnType<typeof setTimeout>,
      reconnecting: ReturnType<typeof setTimeout> | undefined;
    function clear(reason: string) {
      clearTimeout(expiry);
      clearTimeout(delayed);
      clearTimeout(reconnecting);
      reconnecting = undefined;
      current = undefined;
      expires = 0;
      setPoints([]);
      setState(reason);
    }
    function scheduleExpiry(remaining: number, resubscribe: boolean) {
      clearTimeout(expiry);
      clearTimeout(delayed);
      clearTimeout(reconnecting);
      reconnecting = undefined;
      expires = Date.now() + remaining;
      expiry = setTimeout(() => {
        clear("Waiting for readings");
        // Re-subscribe if a silent transport failure lost the disconnect.
        if (resubscribe) socket?.close();
      }, remaining);
    }
    function confirm(point: Point, serverTime: number, seen: number) {
      const remaining = remainingPresence(seen, serverTime);
      if (!remaining) return clear("Waiting for readings");
      scheduleExpiry(remaining, true);
      const wait = DELAYED_MS - (serverTime - point.t);
      setState(wait > 0 ? "Connected" : "Delayed");
      if (wait > 0) delayed = setTimeout(() => setState("Delayed"), wait);
    }
    function connect() {
      if (stop) return;
      if (!current) setState("Connecting");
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
          if (!Number.isFinite(msg.serverTime)) throw Error();
          if (msg.type === "presence") {
            if (!current || current.id !== msg.id) throw Error();
            // A pong keeps the link alive. It cannot advance the chart,
            // change the measurement time or restart paused alarms.
            return confirm(current, msg.serverTime, msg.seen);
          }
          if (msg.type !== "snapshot" && msg.type !== "reading") throw Error();
          const readings: Point[] =
            msg.type === "snapshot" ? msg.readings : [msg.reading];
          if (!Array.isArray(readings)) throw Error();
          attempt = 0;
          if (msg.type === "snapshot" && !readings.length && msg.interrupted) {
            // Only keep an already visible session. A resubscription sees the
            // original interruption time and cannot extend the grace period.
            const remaining = remainingReconnect(
              current,
              msg.interrupted,
              msg.seen,
              msg.serverTime,
            );
            if (!remaining) return clear("Waiting for readings");
            scheduleExpiry(remaining, false);
            setState("Reconnecting");
            return;
          }
          const [next] = liveWindow(readings, msg.serverTime, msg.seen);
          if (!next) return clear("Waiting for readings");
          if (!Array.isArray(next.probes) || next.probes.length !== 4)
            throw Error();
          if (current && next.id !== current.id && !newerReading(current, next))
            return;
          current = next;
          confirm(next, msg.serverTime, msg.seen ?? next.t);
          setPoints((old) => appendReading(old, next));
        } catch {
          clear("Disconnected");
          ws.close();
        }
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (stop || socket !== ws) return;
        // The viewer and ESP32 use separate sockets. A brief viewer reconnect
        // should not unmount the cabin. An empty snapshot still clears it.
        if (current) {
          clearTimeout(delayed);
          reconnecting ??= setTimeout(() => setState("Reconnecting"), 1200);
        } else clear("Disconnected");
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
      clearTimeout(expiry);
      clearTimeout(delayed);
      clearTimeout(reconnecting);
      socket?.close();
    };
  }, [config]);
  return { config, state, points };
}
