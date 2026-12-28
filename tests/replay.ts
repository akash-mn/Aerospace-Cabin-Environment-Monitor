import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { frame } from "../lib/server/frames";
const samples = readFileSync(process.argv[2], "utf8").trim().split("\n");
assert.equal(samples.length, 246);
for (const line of samples) frame.parse(JSON.parse(line));
console.log(
  "All " + samples.length + " firmware messages match the v2 receiver.",
);
