import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { enabled, validDevice, canRead } from "./server/access";
import { decode } from "./server/frames";
import { cache } from "./server/db";
import { STREAM, writePoint, pending } from "./server/storage";
import { notify } from "./server/webhook";
import { liveWindow, isFresh } from "./live";
import type { Point } from "./types";

type Feed = "live" | "compact" | "full";
const clients = new Map<WebSocket, Feed>();
const legacy = (p: Point) => (p.probes[0] ? { t: p.t, ...p.probes[0] } : null);
function send(ws: WebSocket, payload: unknown) {
  if (ws.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 2_000_000) return ws.close(1013, "Slow consumer");
  ws.send(JSON.stringify({ ...(payload as object), serverTime: Date.now() }));
}
function parse(row: [string, string[]]): Point {
  return JSON.parse(row[1][1]);
}
let cursor = "",
  timer: ReturnType<typeof setTimeout> | undefined,
  running = false;
async function poll() {
  if (!clients.size || running) return;
  running = true;
  try {
    const rows = await cache().xrange(STREAM, "(" + cursor, "+", "COUNT", 100);
    const backlog =
      rows.length && process.env.DATABASE_URL ? await pending() : 0;
    for (const row of rows) {
      cursor = row[0];
      const point = parse(row);
      for (const [ws, feed] of clients) {
        if (feed === "live" && !isFresh(point.t, Date.now())) continue;
        if (feed === "compact") {
          const reading = legacy(point);
          if (reading && reading.dew != null)
            send(ws, { type: "reading", reading });
        } else send(ws, { type: "reading", reading: point, backlog });
      }
    }
  } catch {
    for (const ws of clients.keys()) ws.close(1011, "Live cache unavailable");
  } finally {
    running = false;
    if (clients.size) timer = setTimeout(poll, 1100);
  }
}
async function subscribe(ws: WebSocket, feed: Feed) {
  const compact = feed === "compact";
  const backlog = process.env.DATABASE_URL ? await pending() : 0;
  const rows = await cache().xrevrange(
    STREAM,
    "+",
    "-",
    "COUNT",
    compact ? 60 : 600,
  );
  const newest = rows[0]?.[0] ?? "0-0";
  const samples = rows.reverse().map(parse);
  if (ws.readyState !== WebSocket.OPEN) return;
  send(
    ws,
    compact
      ? {
          type: "snapshot",
          readings: samples.map(legacy).filter((v) => v?.dew != null),
        }
      : {
          type: "snapshot",
          readings: feed === "live" ? liveWindow(samples, Date.now()) : samples,
          backlog,
          archive: !!process.env.DATABASE_URL,
        },
  );
  if (!clients.size && !running) {
    cursor = newest;
    clearTimeout(timer);
    timer = setTimeout(poll, 500);
  }
  clients.set(ws, feed);
}
export function registerTelemetrySocket(
  ws: WebSocket,
  version: 1 | 2 = 1,
  onDevice?: (event: string) => void,
) {
  if (!enabled()) {
    ws.close(1013, "Telemetry is unconfigured");
    return;
  }
  const start = Date.now(),
    session = "legacy:" + randomUUID();
  let role: "device" | "reader" | undefined,
    last = 0,
    inFlight = 0;
  const expire = setTimeout(
    () => ws.close(1008, "Authentication required"),
    10000,
  );
  function clean() {
    clearTimeout(expire);
    clients.delete(ws);
    if (!clients.size) clearTimeout(timer);
  }
  ws.on("close", clean);
  ws.on("error", clean);
  ws.on("message", (raw, binary) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (binary || raw.toString().length > 4096) {
      ws.close(1003, "Invalid frame");
      return;
    }
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      ws.close(1007, "Invalid JSON");
      return;
    }
    if (!role) {
      clearTimeout(expire);
      // Only a bare v2 subscribe is a public live viewer. A supplied invalid
      // credential must never fall back to public access or allow a write.
      const live =
        version === 2 &&
        message?.type === "subscribe" &&
        Object.keys(message).length === 1;
      if (live || (message?.type === "subscribe" && canRead(message.token))) {
        role = "reader";
        void subscribe(
          ws,
          live ? "live" : version === 1 ? "compact" : "full",
        ).catch(() => ws.close(1011, "Cannot read telemetry"));
        return;
      }
      if (message?.type === "auth" && validDevice(message.token, version)) {
        role = "device";
        ws.send("AUTH_OK");
        onDevice?.("Device authenticated. Waiting for telemetry.");
        return;
      }
      ws.send("AUTH_ERROR");
      ws.close(1008, "Access denied");
      return;
    }
    const now = Date.now();
    if (role !== "device" || now - last < 500 || inFlight >= 4) {
      ws.close(1008, "Device rate or role");
      return;
    }
    const p = decode(message, version, now, session, start);
    if (!p) {
      ws.close(1008, "Invalid telemetry");
      return;
    }
    const first = last === 0;
    last = now;
    inFlight++;
    void writePoint(p)
      .then((state) => {
        if (first) onDevice?.("First reading received (" + state + ").");
        if (version === 2 && ws.readyState === WebSocket.OPEN)
          ws.send((state === "stored" ? "ACK " : "BUFFERED ") + message.seq);
        void notify(p).catch(() =>
          console.warn("[AeroSense] Notification failed"),
        );
      })
      .catch(() => ws.close(1011, "Storage unavailable"))
      .finally(() => {
        inFlight--;
      });
  });
}
