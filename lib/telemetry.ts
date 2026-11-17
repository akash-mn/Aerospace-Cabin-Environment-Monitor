import { randomUUID, timingSafeEqual } from "node:crypto";
import Redis from "ioredis";
import { WebSocket, type RawData } from "ws";
import type { Reading } from "@/lib/cabin";

const STREAM_KEY = "cabin:telemetry";
const MAX_READINGS = 60;
const MAX_TELEMETRY_RATE_MS = 500;
const INSTANCE_ID = randomUUID();

type ClientRole = "device" | "dashboard";
type TelemetryMessage = {
  type: "telemetry";
  temp: number;
  hum: number;
  dew: number;
};
type StreamEntry = [string, string[]];
type StreamResult = [string, StreamEntry[]][];

const connections = new Map<WebSocket, ClientRole | null>();
const dashboards = new Set<WebSocket>();

let redis: Redis | undefined;
let streamReader: Redis | undefined;
let streamCursor = "0-0";
let streamTask: Promise<void> | undefined;

function getRedis(): Redis {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("REDIS_URL is missing. Add the Upstash Redis integration and pull its environment variables.");
  if (!redis) {
    redis = new Redis(url, {
      maxRetriesPerRequest: null,
      retryStrategy: (times) => Math.min(times * 200, 5000),
    });
    redis.on("error", (error) => console.error("[telemetry] Redis error:", error.message));
  }
  return redis;
}

function getDeviceToken(): string {
  const token = process.env.TELEMETRY_WS_TOKEN;
  if (!token || token.length < 32) {
    throw new Error("TELEMETRY_WS_TOKEN must be at least 32 characters and match the Wokwi sketch.");
  }
  return token;
}

function isValidToken(candidate: unknown): candidate is string {
  if (typeof candidate !== "string") return false;
  const expected = getDeviceToken();
  const candidateBuffer = Buffer.from(candidate);
  const expectedBuffer = Buffer.from(expected);
  return candidateBuffer.length === expectedBuffer.length && timingSafeEqual(candidateBuffer, expectedBuffer);
}

function parseJson(data: RawData): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(data.toString());
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch (error) {
    console.warn("[telemetry] Ignoring invalid JSON from WebSocket client.");
  }
  return null;
}

function isValidTelemetry(message: Record<string, unknown>): message is Record<string, unknown> & TelemetryMessage {
  return (
    message.type === "telemetry" &&
    typeof message.temp === "number" &&
    Number.isFinite(message.temp) &&
    message.temp >= -100 &&
    message.temp <= 150 &&
    typeof message.hum === "number" &&
    Number.isFinite(message.hum) &&
    message.hum >= 0 &&
    message.hum <= 100 &&
    typeof message.dew === "number" &&
    Number.isFinite(message.dew) &&
    message.dew >= -100 &&
    message.dew <= 100
  );
}

function parseReading(value: unknown): Reading | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const reading = value as Record<string, unknown>;
  if (
    typeof reading.t !== "number" ||
    !Number.isFinite(reading.t) ||
    typeof reading.temp !== "number" ||
    !Number.isFinite(reading.temp) ||
    typeof reading.hum !== "number" ||
    !Number.isFinite(reading.hum) ||
    typeof reading.dew !== "number" ||
    !Number.isFinite(reading.dew)
  ) {
    return null;
  }
  return { t: reading.t, temp: reading.temp, hum: reading.hum, dew: reading.dew };
}

function send(socket: WebSocket, message: unknown): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(message), (error) => {
    if (error) console.error("[telemetry] WebSocket send failed:", error.message);
  });
}

function broadcast(reading: Reading): void {
  const message = { type: "reading", reading };
  for (const socket of dashboards) send(socket, message);
}

function fieldsToObject(fields: string[]): Record<string, string> {
  const output: Record<string, string> = {};
  for (let i = 0; i + 1 < fields.length; i += 2) output[fields[i]] = fields[i + 1];
  return output;
}

async function loadRecentReadings(): Promise<Reading[]> {
  const entries = (await getRedis().xrevrange(STREAM_KEY, "+", "-", "COUNT", MAX_READINGS)) as StreamEntry[];
  return entries
    .map(([, fields]) => {
      const payload = fieldsToObject(fields).data;
      if (!payload) return null;
      try {
        return parseReading(JSON.parse(payload));
      } catch (error) {
        console.error("[telemetry] Invalid reading found in Redis stream.");
      }
      return null;
    })
    .filter((reading): reading is Reading => reading !== null)
    .reverse();
}

async function readStream(client: Redis): Promise<void> {
  while (streamReader === client && connections.size > 0) {
    try {
      const result = (await client.xread(
        "BLOCK",
        1000,
        "STREAMS",
        STREAM_KEY,
        streamCursor,
      )) as StreamResult | null;

      for (const [, entries] of result ?? []) {
        for (const [id, fields] of entries) {
          streamCursor = id;
          const values = fieldsToObject(fields);
          if (values.origin === INSTANCE_ID || !values.data) continue;

          const reading = parseReading(JSON.parse(values.data));
          if (reading) broadcast(reading);
        }
      }
    } catch (error) {
      if (streamReader !== client) return;
      console.error("[telemetry] Redis stream reader failed:", error);
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

async function startStreamReader(): Promise<void> {
  if (streamTask) return streamTask;

  const client = getRedis();
  const reader = client.duplicate();
  streamReader = reader;
  streamTask = (async () => {
    try {
      const latest = (await client.xrevrange(STREAM_KEY, "+", "-", "COUNT", 1)) as StreamEntry[];
      streamCursor = latest[0]?.[0] ?? "0-0";
      void readStream(reader);
    } catch (error) {
      reader.disconnect();
      streamReader = undefined;
      streamTask = undefined;
      throw error;
    }
  })();
  return streamTask;
}

function stopStreamReader(): void {
  const reader = streamReader;
  streamReader = undefined;
  streamTask = undefined;
  if (reader) void reader.quit().catch((error) => console.error("[telemetry] Could not close Redis reader:", error));
}

async function joinDashboard(socket: WebSocket): Promise<void> {
  try {
    await startStreamReader();
    const readings = await loadRecentReadings();
    send(socket, { type: "snapshot", readings });
  } catch (error) {
    console.error("[telemetry] Could not load dashboard telemetry:", error);
    send(socket, { type: "error", error: "Could not read telemetry from Redis." });
    socket.close(1011, "Telemetry store unavailable");
  }
}

async function saveTelemetry(message: TelemetryMessage): Promise<void> {
  const reading: Reading = {
    t: Date.now(),
    temp: message.temp,
    hum: message.hum,
    dew: message.dew,
  };
  const payload = JSON.stringify(reading);

  await startStreamReader();
  await getRedis().xadd(
    STREAM_KEY,
    "MAXLEN",
    MAX_READINGS,
    "*",
    "data",
    payload,
    "origin",
    INSTANCE_ID,
  );
  broadcast(reading);
}

export function registerTelemetrySocket(socket: WebSocket): void {
  connections.set(socket, null);

  socket.on("message", (data, isBinary) => {
    if (isBinary) {
      socket.close(1003, "Text messages required");
      return;
    }
    const message = parseJson(data);
    if (!message) {
      socket.close(1007, "Invalid JSON");
      return;
    }

    const role = connections.get(socket);
    if (!role) {
      if (message.type === "subscribe") {
        connections.set(socket, "dashboard");
        dashboards.add(socket);
        void joinDashboard(socket);
        return;
      }
      if (message.type === "auth" && isValidToken(message.token)) {
        connections.set(socket, "device");
        socket.send("AUTH_OK");
        void startStreamReader().catch((error) => {
          console.error("[telemetry] Could not start Redis stream reader:", error);
          socket.close(1011, "Telemetry store unavailable");
        });
        return;
      }
      socket.close(1008, "Send subscribe or valid device authentication first");
      return;
    }

    if (role !== "device" || !isValidTelemetry(message)) {
      socket.close(1008, "Invalid telemetry message");
      return;
    }

    const lastReadingAt = socketKeys.get(socket) ?? 0;
    if (Date.now() - lastReadingAt < MAX_TELEMETRY_RATE_MS) {
      socket.close(1008, "Telemetry rate limit exceeded");
      return;
    }
    socketKeys.set(socket, Date.now());
    void saveTelemetry(message).catch((error) => {
      console.error("[telemetry] Could not save device reading:", error);
      socket.close(1011, "Telemetry store unavailable");
    });
  });

  socket.on("close", () => unregister(socket));
  socket.on("error", (error) => {
    console.error("[telemetry] WebSocket error:", error.message);
    unregister(socket);
  });
}

const socketKeys = new WeakMap<WebSocket, number>();

function unregister(socket: WebSocket): void {
  connections.delete(socket);
  dashboards.delete(socket);
  if (connections.size === 0) stopStreamReader();
}
