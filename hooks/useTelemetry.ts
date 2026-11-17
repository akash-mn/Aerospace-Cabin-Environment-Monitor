"use client";

import { useEffect, useState } from "react";
import type { Reading } from "@/lib/cabin";

export type Mode = "connecting" | "live" | "offline";

const MAX_POINTS = 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReading(value: unknown): value is Reading {
  if (!isRecord(value)) return false;
  return (
    typeof value.t === "number" &&
    Number.isFinite(value.t) &&
    typeof value.temp === "number" &&
    Number.isFinite(value.temp) &&
    typeof value.hum === "number" &&
    Number.isFinite(value.hum) &&
    typeof value.dew === "number" &&
    Number.isFinite(value.dew)
  );
}

export function useTelemetry() {
  const [readings, setReadings] = useState<Reading[]>([]);
  const [mode, setMode] = useState<Mode>("connecting");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;

    function connect() {
      if (!active) return;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const nextSocket = new WebSocket(`${protocol}//${window.location.host}/api/ws`);
      socket = nextSocket;

      nextSocket.onopen = () => {
        attempts = 0;
        setMode("connecting");
        setError(null);
        nextSocket.send(JSON.stringify({ type: "subscribe" }));
      };

      nextSocket.onmessage = (event) => {
        let message: unknown;
        try {
          message = JSON.parse(String(event.data));
        } catch {
          setError("The telemetry server sent an invalid message.");
          nextSocket.close();
          return;
        }

        if (!isRecord(message)) {
          setError("The telemetry server sent an invalid message.");
          nextSocket.close();
          return;
        }

        if (message.type === "error" && typeof message.error === "string") {
          setError(message.error);
          return;
        }

        if (message.type === "snapshot" && Array.isArray(message.readings)) {
          if (!message.readings.every(isReading)) {
            setError("The telemetry server sent invalid readings.");
            nextSocket.close();
            return;
          }
          const snapshot = message.readings.slice(-MAX_POINTS);
          setReadings(snapshot);
          if (snapshot.length > 0) setMode("live");
          setError(null);
          return;
        }

        const incomingReading = message.reading;
        if (message.type === "reading" && isReading(incomingReading)) {
          setReadings((current) => [...current.slice(-(MAX_POINTS - 1)), incomingReading]);
          setMode("live");
          setError(null);
          return;
        }

        setError("The telemetry server sent an unexpected message.");
        nextSocket.close();
      };

      nextSocket.onerror = () => {
        if (active) setError("Cannot connect to the telemetry server. Check the Vercel deployment, Redis, and token settings.");
      };

      nextSocket.onclose = () => {
        if (!active) return;
        setMode("offline");
        setError("Disconnected from the telemetry server. Reconnecting…");
        const delay = Math.min(1000 * 2 ** attempts, 15000);
        attempts += 1;
        reconnectTimer = setTimeout(connect, delay);
      };
    }

    connect();

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);

  return { readings, mode, error };
}
