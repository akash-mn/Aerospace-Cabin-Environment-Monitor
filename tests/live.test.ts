import assert from "node:assert/strict";
import { test } from "node:test";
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
