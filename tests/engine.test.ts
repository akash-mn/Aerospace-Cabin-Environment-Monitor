import {
  describe as dashboardStatus,
  sample as channelReading,
} from "../lib/cabin";
import { test } from "node:test";
import { X509Certificate } from "node:crypto";
import assert from "node:assert/strict";
import { analyze, inspect } from "../lib/analysis";
import { initial, simulate } from "./simulation";
import { classify } from "../lib/forest";
import { altitude, dew, limits, type Mode } from "../lib/types";
import { decode } from "../lib/server/frames";
import { pgConfig } from "../lib/server/db";
import { canRead, validDevice, validReader } from "../lib/server/access";
import sample from "./fixture.json";

const run = (mode: Mode, sec: number) =>
  analyze(simulate({ ...initial, mode }).slice(0, 1 + sec / 2), 720);

test("time-normalized rear trend and forecast horizon", () => {
  const a = run("ramp", 120);
  assert.equal(a.p.probes[2]?.temp, 22.8);
  assert.equal(a.trend.rate, 0.4);
  assert.equal(a.trend.eta, 180);
  assert.equal(a.trend.at(5), 24.8);
  assert.equal(a.trend.at(10), 26.8);
  assert.equal(classify(a), "Coherent warming");
  assert.equal(run("ramp", 118).trend.rate, null);
});

test("front/rear mean masks a localized high, preserving its advisory history", () => {
  const a = run("ramp", 600);
  assert.equal(a.d.avg, 24);
  assert.equal(a.d.values[2]?.temp, 26);
  assert.equal(a.d.values[0]?.temp, 22);
  assert(a.open);
  assert.equal(a.trend.firstWatch, 120);
  assert(!a.d.split);
  assert.equal(a.tones[2], "alarm");
  assert.equal(a.p.trim, 0);
});

test("a short excursion is visible without a sustained event or extrapolation", () => {
  const a = run("spike", 600);
  assert(a.trend.spike);
  assert.equal(a.trend.at(5), null);
  assert.equal(a.tones[2], "alarm");
  assert.equal(a.open, false);
  assert.equal(run("spike", 610).above, 2);
  assert.equal(classify(a), "Abrupt excursion");
});

test("disagreement keeps raw highs, suspends fusion and PID, and does not elect a winner", () => {
  const a = run("drift", 540);
  assert(a.d.split && a.d.issues.includes("Rear probes disagree"));
  assert(a.d.issues.some((x) => x.includes("above")));
  assert.equal(a.d.avg, null);
  assert.equal(a.trend.eta, null);
  assert.equal(a.p.trim, 0);
  assert.equal(classify(a), "Probe divergence");
  const b = run("common", 600);
  assert(b.open && !b.d.split);
});
test("a hole in the data is excluded from exposure", () => {
  const a = run("gap", 560);
  assert(a.d.missing && a.open);
  assert.equal(a.d.margin, null);
  assert.equal(a.trend.rate, null);
  assert.equal(classify(a), null);
  assert.equal(run("gap", 1200).unknown, 90);
});
test("event hysteresis and measured return are separate", () => {
  const a = run("ramp", 1200);
  assert.equal(a.confirmed, 332);
  assert.equal(a.returned, 240);
  assert.equal(a.cleared, 1050);
  assert(!a.open);
});
test("closed loop reaches setpoint after load removal, with bounded hot trim", () => {
  const a = run("pid", 1200);
  assert(a.items.every((i) => i.point.trim! >= 0 && i.point.trim! <= 90));
  assert(Math.abs(a.d.values[2]!.temp - 22) < 0.1);
  assert(a.returned != null && a.returned > 0);
});
test("dew point validity, surface alert, and phase bands", () => {
  assert.equal(dew(22, 0), null);
  assert.equal(dew(22, 100), 22);
  assert.equal(dew(22, 45), 9.52);
  assert.equal(altitude(101325), 0);
  assert.equal(altitude(null), null);
  const p = simulate({ ...initial, wall: 8 })[0];
  assert(inspect(p).issues.includes("Condensation possible"));
  assert.notDeepEqual(limits("CRUISE"), limits("GROUND"));
  assert(run("dry", 590).d.issues.some((x) => x.includes("humidity low")));
});
test("one-channel firmware never invents a rear reading", () => {
  const p = decode(
    { type: "telemetry", temp: 21.9, hum: 45, dew: 9.4 },
    1,
    10000,
    "legacy:test",
    3000,
  )!;
  const a = analyze([p]);
  assert.equal(p.sec, 7);
  assert.equal(a.score, null);
  assert.equal(a.d.avg, null);
  assert.equal(a.d.tones[2], "unknown");
});
test("v2 preserves edge timestamps, rejects invalid frames, and survives retransmission", () => {
  const p = decode(sample, 2, 10000, "", 0)!;
  assert.equal(analyze([p]).confirmed, 338);
  assert.equal(analyze([p]).trend.firstWatch, 120);
  assert.equal(p.id, decode(sample, 2, 10100, "", 0)?.id);
  for (const change of [
    { v: 1 },
    { hum: 105 },
    { temp: 26 },
    { extra: true },
    { device: "bad id" },
    { hotTrimDeg: 120 },
    { limits: { ...sample.limits, maxC: 14 } },
  ]) {
    assert.equal(decode({ ...sample, ...change }, 2, 10000, "", 0), null);
  }
});
test("remote PG enforces TLS verification even if the URI includes SSL overrides", () => {
  const uri =
    "postgres://user:p%40ss@demo.aivencloud.com:20213/defaultdb?sslmode=disable";
  assert.throws(() => pgConfig(uri, ""), /AIVEN_CA_CERT/);
  const cfg = pgConfig(uri, "a\\nb");
  assert.deepEqual(cfg.ssl, { rejectUnauthorized: true, ca: "a\nb" });
  assert.equal(cfg.password, "p@ss");
  assert.equal(cfg.port, 20213);
});
test("only Zeta can use the bundled public Aiven CA, with explicit rotation", () => {
  const host = "pg-23f61bc6-hhh127854-92e9.g.aivencloud.com";
  const url = (name: string) =>
    `postgres://test@${name}:16906/defaultdb?sslmode=disable`;
  const { ssl } = pgConfig(url(host), "  ");
  assert(ssl && typeof ssl === "object" && typeof ssl.ca === "string");
  assert.equal(ssl.rejectUnauthorized, true);
  const ca = new X509Certificate(ssl.ca);
  assert(ca.ca && ca.verify(ca.publicKey));
  assert.equal(
    ca.fingerprint256,
    "02:21:C7:68:FE:21:E4:E0:D3:7A:82:FB:45:EF:06:B7:76:67:9D:E0:36:52:DC:E0:8D:9A:C8:B3:0E:79:44:D2",
  );
  assert.deepEqual(pgConfig(url(host), "replacement").ssl, {
    ca: "replacement",
    rejectUnauthorized: true,
  });
  assert.throws(() => pgConfig(url("other-" + host), ""), /AIVEN_CA_CERT/);
  assert.deepEqual(pgConfig(url(host + ".example.org"), "").ssl, {
    rejectUnauthorized: true,
  });
});
test("different token roles, no implicit read from device secrets", () => {
  const write = "w".repeat(40),
    read = "r".repeat(40),
    v2 = "v".repeat(40);
  process.env.TELEMETRY_WS_TOKEN = write;
  process.env.AERO_DEVICE_TOKEN = v2;
  process.env.AERO_READ_TOKEN = read;
  assert(validDevice(write, 1) && !validDevice(write, 2) && validDevice(v2, 2));
  assert(validReader(read) && !validReader(v2) && !validDevice(read, 2));
  assert(!canRead(undefined) && !canRead(write) && !canRead(v2));
  assert(!validDevice(undefined, 2) && !validDevice("", 2));
  assert(!validDevice(v2.toUpperCase(), 2) && !validDevice(v2 + " ", 2));
  delete process.env.AERO_DEVICE_TOKEN;
  assert(!validDevice(write, 2) && validDevice(write, 1));
  process.env.AERO_DEVICE_TOKEN = write;
  assert(!validDevice(write, 1) && !validDevice(write, 2));
  process.env.AERO_DEVICE_TOKEN = v2;
  process.env.AERO_READ_TOKEN = write;
  assert(!validReader(write) && !validDevice(write, 1));
  process.env.AERO_READ_TOKEN = v2;
  assert(!canRead(v2) && !validDevice(v2, 2));
});

test("dashboard preserves transmitted ESP32 fields even when recomputing would change the margin", () => {
  const raw = {
    ...sample,
    mode: "ramp",
    simS: 90,
    marginC: -2.8,
    status: "CONDENSE POSSIBLE",
    hotTrimDeg: 9,
    probes: {
      ...sample.probes,
      rearA: { temp: 22.6, hum: 46, dew: 10.4 },
      rearB: { temp: 22.6, hum: 46, dew: 10.4 },
    },
    flags: { ...sample.flags, high: false },
    rear: {
      ...sample.rear,
      state: "BELOW_OR_AT_TARGET",
      eventOpen: false,
      rateCMin: null,
      etaS: null,
    },
  };
  const p = decode(raw, 2, 1024, "", 0)!;
  assert.deepEqual(p.board?.flags, raw.flags);
  assert.equal(p.board?.status, raw.status);
  assert.equal(p.board?.seq, raw.seq);
  assert.equal(p.trim, 9);
  const a = analyze([p]);
  assert.equal(a.d.margin, -2.8);
  assert.equal(dashboardStatus(a).code, "DEW");
  assert.equal(a.trend.eta, null);
});
test("an overheat on an unselected channel has its own red alert and tiles", () => {
  const p = decode(sample, 2, 3200, "", 0)!;
  const alert = dashboardStatus(analyze([p]));
  assert.equal(channelReading(p, 0).temp, 22);
  assert.equal(alert.title, "Cabin is too hot");
  assert.equal(alert.tiles?.[0]?.value, "26.0");
  assert.match(alert.detail, /Rear A/);
});
test("device null readings and invalid pairs stay unknown, even if a cached margin is supplied", () => {
  const p = decode(
    {
      ...sample,
      probes: { ...sample.probes, rearA: { temp: null, hum: null, dew: null } },
      flags: { ...sample.flags, missing: true, stale: true },
    },
    2,
    3000,
    "",
    0,
  )!;
  const a = analyze([p]);
  assert.equal(channelReading(p, 2).temp, null);
  assert.equal(a.d.avg, null);
  assert.equal(a.d.margin, null);
  assert.equal(a.trend.at(5), null);
  assert(a.d.issues.includes("Rear probes stale"));
  assert.match(dashboardStatus(a).detail, /Rear B/);
});
