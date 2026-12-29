import { test } from "node:test";
import assert from "node:assert/strict";
import { queuedBatches } from "../lib/server/storage";
import { archiveIssue, exportRange } from "../lib/server/archive";
import { csvHeader, csvRow } from "../lib/csv";
import { inspect } from "../lib/analysis";
import { decode } from "../lib/server/frames";
import sample from "./fixture.json";

test("only whole rolling days one through seven can be exported", () => {
  const end = Date.parse("2026-12-29T12:34:56.789Z");
  for (let d = 1; d <= 7; d++)
    assert.deepEqual(exportRange(String(d), end), {
      start: end - d * 86400000,
      end,
    });
  for (const input of [
    null,
    "",
    "0",
    "-1",
    "8",
    "1e0",
    "01",
    "7.0",
    "1  ",
    "all",
    "1,7",
  ])
    assert.equal(exportRange(input, end), null);
});
test("archive diagnostics never return connection strings or passwords", () => {
  const err = Object.assign(new Error("postgres://sensitive"), {
    code: "28P01",
  });
  assert.equal(archiveIssue(err), "database_auth");
  assert.equal(archiveIssue(new Error("Missing AIVEN_CA_CERT")), "ca_required");
  assert.equal(
    archiveIssue({ code: "SELF_SIGNED_CERT_IN_CHAIN" }),
    "certificate",
  );
  assert.equal(archiveIssue({ code: "42501" }), "database_permissions");
  assert.equal(archiveIssue({ message: "secret" }), "archive_unavailable");
});
test("CSV preserves independent probes, timestamps and missing readings", () => {
  const point = decode(
    { ...sample, mode: "sensors", device: "-example" },
    2,
    1000,
    "",
    0,
  )!;
  point.probes[1] = null;
  const row = csvRow({ point, d: inspect(point) }, "Wokwi sensors");
  assert.equal(row.split(",").length, csvHeader.split(",").length);
  assert.match(row, /"1970-01-01T00:00:01.000Z"/);
  assert.match(row, /"22","45","9.52",,,,"26","57"/);
  assert.match(row, /"'-example"/);
});

test("queued download excludes scenarios, manual imports, expired and flushed records", async (t) => {
  const slider = { ...sample, mode: "sensors" };
  const raw = (frame: unknown, time: number) =>
    JSON.stringify(decode(frame, 2, time, "", 0));
  const payloads = [
    raw(sample, 1001),
    raw({ ...slider, device: "serial-aerosense-01" }, 1001),
    raw(slider, 999),
    raw(slider, 1000),
    null,
    raw(slider, 2000),
  ];
  // Use an in-memory, read-only stand-in for the shared server Redis client.
  const shared = globalThis as typeof globalThis & { aeroCache?: unknown };
  const previous = shared.aeroCache,
    url = process.env.REDIS_URL;
  t.after(() => {
    if (previous === undefined) delete shared.aeroCache;
    else shared.aeroCache = previous;
    if (url === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = url;
  });
  process.env.REDIS_URL = "redis://127.0.0.1";
  shared.aeroCache = {
    async zrangebyscore(_key: string, start: number, end: string) {
      assert.equal(start, 1000);
      assert.equal(end, "(2000");
      return payloads.map((_, index) => String(index));
    },
    async hmget(_key: string, ...ids: string[]) {
      return ids.map((id) => payloads[Number(id)]);
    },
  };
  const stream = queuedBatches(
    { start: 1000, end: 2000 },
    new AbortController().signal,
  );
  assert.deepEqual((await stream.next()).value, [
    decode(slider, 2, 1000, "", 0),
  ]);
  assert.equal((await stream.next()).done, true);
});
