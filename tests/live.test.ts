import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FRESH_MS,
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
  assert.deepEqual(liveWindow([point(FRESH_MS + 1)], now), []);
  assert.deepEqual(liveWindow([point(-500)], now), []);
  assert.equal(liveWindow([point(FRESH_MS)], now).length, 1);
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

test("sensor resets, late frames and expired gaps cannot restore previous charts", () => {
  const p = (t: number, seq: number, run = 1, boot = sample.boot) =>
    decode({ ...sample, mode: "sensors", run, seq, boot }, 2, t, "", 0)!;
  const series = [p(1000, 1), p(3000, 2)];
  assert.deepEqual(appendReading([series[0]], series[1]), series);
  assert.equal(appendReading(series, p(4000, 2)), series);
  assert.equal(appendReading(series, p(4000, 1)), series);
  assert.equal(appendReading(series, p(500, 3)), series);
  for (const fresh of [
    p(10000, 3),
    p(5000, 3, 2),
    p(5000, 1, 1, "1111111111111111"),
  ]) {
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
