import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { WebSocket } from "ws";
import { registerTelemetrySocket } from "../lib/telemetry";
import { boardModes, SERIAL_TEST_DEVICE } from "../lib/types";
import {
  PRESENCE_MS,
  RECONNECT_MS,
  remainingPresence,
  remainingReconnect,
  liveWindow,
  appendReading,
  isSensorReading,
} from "../lib/live";
import { decode } from "../lib/server/frames";
import { localDashboardRequest } from "../scripts/local-browser";
import sample from "./fixture.json";

test("production v2 publishes each button mode and clears only on close", async (t) => {
  const shared = globalThis as typeof globalThis & { aeroCache?: unknown };
  const previous = shared.aeroCache;
  const env = process.env;
  const token = "k".repeat(40);
  process.env = {
    NODE_ENV: "test",
    REDIS_URL: "redis://127.0.0.1",
    AERO_DEVICE_TOKEN: token,
  };
  let now = 100000;
  t.mock.method(Date, "now", () => now);
  const live: string[] = [],
    replies: string[] = [];
  // Capture the writes addressed to the single-entry public stream.
  shared.aeroCache = {
    async eval(_script: string, count: number, ...args: string[]) {
      if (args[0] === "aerosense:{v2}:live") {
        const payload = args[count + 2];
        live.push(payload ? JSON.parse(payload).mode : "clear");
      }
      return 1;
    },
  };
  const socket = Object.assign(new EventEmitter(), {
    readyState: WebSocket.OPEN,
    send: (reply: string) => replies.push(reply),
    close: (code: number) => assert.fail("Unexpected close " + code),
  });
  t.after(() => {
    socket.emit("close", 1000);
    process.env = env;
    if (previous === undefined) delete shared.aeroCache;
    else shared.aeroCache = previous;
  });
  registerTelemetrySocket(socket as unknown as WebSocket, 2);
  socket.emit("message", JSON.stringify({ type: "auth", token }), false);
  assert.deepEqual(replies, ["AUTH_OK"]);
  const cycle = [...boardModes, "sensors"];
  for (const [i, mode] of [...cycle, "dry", "sensors"].entries()) {
    now += 2000;
    const device = i === cycle.length + 1 ? SERIAL_TEST_DEVICE : sample.device;
    socket.emit(
      "message",
      JSON.stringify({ ...sample, device, mode, run: i + 1, seq: i + 1 }),
      false,
    );
    await setImmediate();
    assert.equal(replies.at(-1), "BUFFERED " + (i + 1));
  }
  assert.deepEqual(live, cycle);
  socket.emit("close", 1000);
  assert.deepEqual(live, [...cycle, "clear"]);
});

test("a delayed v2 batch survives a phase change without allowing sustained flooding", async (t) => {
  const shared = globalThis as typeof globalThis & { aeroCache?: unknown };
  const original = shared.aeroCache;
  const env = process.env;
  const token = "q".repeat(40);
  const replies: string[] = [],
    closes: number[] = [];
  const socket = Object.assign(new EventEmitter(), {
    readyState: WebSocket.OPEN,
    send: (reply: string) => replies.push(reply),
    close: (code: number) => closes.push(code),
  });
  t.after(() => {
    socket.emit("close", 1000);
    process.env = env;
    if (original === undefined) delete shared.aeroCache;
    else shared.aeroCache = original;
  });
  let now = 100000;
  t.mock.method(Date, "now", () => now);
  process.env = {
    NODE_ENV: "test",
    REDIS_URL: "redis://127.0.0.1",
    AERO_DEVICE_TOKEN: token,
  };
  shared.aeroCache = {
    async eval() {
      return 1;
    },
  };
  registerTelemetrySocket(socket as unknown as WebSocket, 2);
  socket.emit("message", JSON.stringify({ type: "auth", token }), false);
  const send = (seq: number) =>
    socket.emit(
      "message",
      JSON.stringify({
        ...sample,
        seq,
        mode: "sensors",
        run: seq < 3 ? 1 : 2,
        phase: seq < 3 ? "GROUND" : "BOARD",
      }),
      false,
    );
  send(1);
  await setImmediate();
  now += 6000;
  for (let seq = 2; seq <= 5; seq++) send(seq);
  await setImmediate();
  assert.deepEqual(closes, []);
  assert.deepEqual(replies, [
    "AUTH_OK",
    ...[1, 2, 3, 4, 5].map((n) => "BUFFERED " + n),
  ]);
  now += 500;
  send(6);
  await setImmediate();
  assert.equal(replies.at(-1), "BUFFERED 6");
  now += 499;
  send(7);
  assert.deepEqual(closes, [1008]);
  assert.equal(replies.length, 7);
});

test("live snapshot includes at most one fresh reading", () => {
  const now = 100000;
  const point = (age: number, run = 1) =>
    decode({ ...sample, run }, 2, now - age, "", 0)!;
  const series = [point(20000), point(6000, 2), point(4000), point(2000)];
  assert.deepEqual(liveWindow([], now), []);
  assert.deepEqual(liveWindow(series, now), series.slice(-1));
  assert.deepEqual(
    liveWindow([point(20000), ...series.slice(-2)], now),
    series.slice(-1),
  );
  assert.deepEqual(liveWindow([point(PRESENCE_MS)], now), []);
  assert.deepEqual(liveWindow([point(-1500)], now), []);
  assert.equal(liveWindow([point(PRESENCE_MS - 1)], now).length, 1);
});

test("only a direct same-origin loopback dashboard gets local tools", () => {
  const headers = {
    host: "127.0.0.1:3000",
    "sec-fetch-site": "same-origin",
    "sec-fetch-dest": "empty",
  };
  const request = (
    changes: Record<string, string> = {},
    url = "/api/history",
    method = "GET",
    ip = "127.0.0.1",
  ) =>
    localDashboardRequest(
      { method, url, headers: { ...headers, ...changes } },
      ip,
      3000,
    );
  assert(request());
  assert(request({ host: "localhost:3000" }, "/api/history?session=one"));
  assert(
    request({ origin: "http://127.0.0.1:3000" }, "/api/ai-diagnose", "POST"),
  );
  assert(!request({}, "/api/ai-diagnose", "POST"));
  assert(!request({}, "/api/aerosense/ws"));
  assert(!request({}, "/api/history", "GET", "192.0.2.1"));
  for (const h of [
    "cf-connecting-ip",
    "x-forwarded-host",
    "forwarded",
    "via",
    "x-forwarded-for",
    "x-real-ip",
    "authorization",
    "ngrok-agent-ips",
    "origin",
    "host",
    "sec-fetch-site",
    "sec-fetch-dest",
  ]) {
    assert(!request({ [h]: "outside.example" }), h);
  }
});

test("sensor resets start new charts and late frames are ignored", () => {
  const p = (t: number, seq: number, run = 1, boot = sample.boot) =>
    decode({ ...sample, mode: "sensors", run, seq, boot }, 2, t, "", 0)!;
  const series = [p(1000, 1), p(3000, 2)];
  assert.deepEqual(appendReading([series[0]], series[1]), series);
  assert.equal(appendReading(series, p(4000, 2)), series);
  assert.equal(appendReading(series, p(4000, 1)), series);
  assert.equal(appendReading(series, p(500, 3)), series);
  assert.deepEqual(appendReading(series, p(10900, 3)), [
    ...series,
    p(10900, 3),
  ]);
  for (const fresh of [p(5000, 3, 2), p(5000, 1, 1, "1111111111111111")]) {
    assert.deepEqual(appendReading(series, fresh), [fresh]);
  }
  assert(isSensorReading(series[0]));
  assert(!isSensorReading(decode(sample, 2, 1000, "", 0)!));
  assert(
    !isSensorReading(
      decode(
        { ...sample, mode: "sensors", device: "serial-aerosense-01" },
        2,
        1000,
        "",
        0,
      )!,
    ),
  );
});

test("a slow simulation keeps its current reading only with valid device presence", () => {
  const point = decode({ ...sample, mode: "sensors" }, 2, 1000, "", 0)!;
  assert.deepEqual(liveWindow([point], 8800), [point]);
  assert.deepEqual(liveWindow([point], 40000), []);
  assert.deepEqual(liveWindow([point], 40000, 35000), [point]);
  assert.deepEqual(liveWindow([], 40000, 35000), []);
  assert.equal(remainingPresence(35000, 35000 + PRESENCE_MS), 0);
  assert.equal(remainingPresence(35500, 35000), PRESENCE_MS);
  assert.equal(remainingPresence(NaN, 35000), 0);
  assert.equal(point.t, 1000);
});

test("unexpected socket loss holds only an existing chart from the same boot and run", () => {
  const point = decode({ ...sample, mode: "sensors" }, 2, 1000, "", 0)!;
  const since = 2000;
  assert.equal(remainingReconnect(undefined, point.session, since, 3500), 0);
  assert.equal(remainingReconnect(point, "other-run", since, 3500), 0);
  assert.equal(
    remainingReconnect(point, point.session, since, 10000),
    RECONNECT_MS - 8000,
  );
  // Re-subscribing to the same marker cannot restart the timer.
  assert.equal(
    remainingReconnect(point, point.session, since, since + RECONNECT_MS),
    0,
  );
  assert.equal(remainingReconnect(point, point.session, NaN, 3000), 0);
  assert.equal(remainingReconnect(point, point.session, 9000, 3000), 0);
  const next = decode(
    { ...sample, mode: "sensors", seq: sample.seq + 2 },
    2,
    15000,
    "",
    0,
  )!;
  assert.deepEqual(appendReading([point], next), [point, next]);
});
