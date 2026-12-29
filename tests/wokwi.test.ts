import { test } from "node:test";
import assert from "node:assert/strict";
import { serialSample, tunnelURL } from "../scripts/wokwi-input";
import { decode } from "../lib/server/frames";
import { SERIAL_TEST_DEVICE } from "../lib/types";
import fixture from "./fixture.json";

test("only accepts a bare Quick Tunnel host or its HTTPS root", () => {
  for (const prefix of ["", "https://"]) {
    assert.equal(
      tunnelURL(prefix + "example.trycloudflare.com/"),
      "wss://example.trycloudflare.com/api/aerosense/ws",
    );
  }
  for (const input of [
    "http://example.trycloudflare.com",
    "user:pass@example.trycloudflare.com",
    "example.trycloudflare.com/other",
    "example.trycloudflare.com?token=x",
    "example.trycloudflare.com.evil.test",
    "localhost:3000",
  ]) {
    assert.throws(() => tunnelURL(input));
  }
});

test("manual serial tests preserve v2 fields, including null probes, with a separate device ID", () => {
  const sample = {
    ...fixture,
    mode: "sensors",
    probes: { ...fixture.probes, rearB: { temp: null, hum: null, dew: null } },
  };
  const output = serialSample(" " + JSON.stringify(sample) + "\r");
  assert.deepEqual(output, { ...sample, device: SERIAL_TEST_DEVICE });
  const decoded = decode(output, 2, 10, "", 0);
  assert(decoded && decoded.board?.device === SERIAL_TEST_DEVICE);
  assert.equal(decoded.probes[3], null);
  assert.notEqual(decoded.session, decode(sample, 2, 10, "", 0)?.session);
});

test("truncated JSON, human summaries, scenarios, extra fields and credentials cannot be sent as serial readings", () => {
  const source = { ...fixture, mode: "sensors" };
  for (const raw of [
    "[sensors 2s] F 23.2 M 22.0 A 22.0 B 22.0",
    JSON.stringify(source).slice(0, -1),
    JSON.stringify(fixture),
    JSON.stringify({ ...source, token: "unexpected" }),
    JSON.stringify({ type: "auth" }),
    JSON.stringify({ ...source, probes: null }),
    JSON.stringify({ ...source, device: "other" }),
  ]) {
    assert.equal(serialSample(raw), undefined);
  }
});
