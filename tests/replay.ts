import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decode, frame } from "../lib/server/frames";
import { appendReading, isLiveReading, isSensorReading } from "../lib/live";
import { boardModes, phases, type Point } from "../lib/types";
const samples = readFileSync(process.argv[2], "utf8").trim().split("\n");
assert.equal(samples.length, 246);
for (const line of samples) {
  const raw = JSON.parse(line);
  frame.parse(raw);
  const p = decode(raw, 2, 1000, "", 0)!;
  assert(isLiveReading(p));
  assert(!isSensorReading(p));
}
const buttons = readFileSync(process.argv[3], "utf8").trim().split("\n");
let chart: Point[] = [];
const seenModes = new Set<string>();
const seenPhases = new Set<string>();
for (const [i, line] of buttons.entries()) {
  const p = decode(JSON.parse(line), 2, 1000 + i * 2000, "", 0);
  assert(p && isLiveReading(p));
  assert.equal(isSensorReading(p), p.mode === "sensors");
  const count = chart.at(-1)?.session === p.session ? chart.length + 1 : 1;
  chart = appendReading(chart, p);
  assert.equal(chart.at(-1), p);
  assert.equal(chart.length, count);
  seenModes.add(p.mode);
  seenPhases.add(p.phase);
}
assert.deepEqual([...seenModes], boardModes);
assert.deepEqual([...seenPhases], phases);
assert.equal(chart.at(-1)?.mode, "sensors");
console.log(
  "All button transitions pass the production live and sensor archive filters.",
);
console.log(
  "All " + samples.length + " firmware messages match the v2 receiver.",
);
