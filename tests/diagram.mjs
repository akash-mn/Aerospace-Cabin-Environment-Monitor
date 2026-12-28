import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const data = JSON.parse(readFileSync("firmware/diagram.json", "utf8"));
const ino = readFileSync("firmware/sketch.ino", "utf8");
const ids = new Set(data.parts.map((p) => p.id));
assert.equal(ids.size, data.parts.length);
const pins = {
  "dht1:SDA": 15,
  "mid:SDA": 25,
  "rearA:SDA": 27,
  "rearB:SDA": 26,
  "oled1:SDA": 21,
  "oled1:SCL": 22,
  "bmp:SDA": 21,
  "bmp:SCL": 22,
  "valve:PWM": 33,
  "surface:SIG": 34,
  "sd:SCK": 18,
  "sd:DO": 19,
  "sd:DI": 23,
  "sd:CS": 13,
  "led1:A": 2,
  "bz1:2": 4,
  "phase:1.l": 32,
  "mode:1.l": 14,
  "action:1.l": 16,
};
const nets = new Set();
for (const [a, b] of data.connections) {
  for (const p of [a, b])
    assert(ids.has(p.split(":")[0]) || p.startsWith("$serialMonitor:"));
  nets.add([a, b].sort().join("|"));
}
function wired(a, b) {
  assert(nets.has([a, b].sort().join("|")), a + " -> " + b);
}
for (const [a, p] of Object.entries(pins)) wired(a, "esp:" + p);
for (const id of [
  "dht1",
  "mid",
  "rearA",
  "rearB",
  "bmp",
  "oled1",
  "sd",
  "surface",
]) {
  wired(id + ":VCC", "esp:3V3");
  wired(
    id + ":GND",
    "esp:GND." + (["bmp", "oled1", "sd"].includes(id) ? 2 : 1),
  );
}
for (const id of ["phase", "mode", "action"]) wired(id + ":2.r", "esp:GND.1");
for (const pair of [
  ["esp:TX", "$serialMonitor:RX"],
  ["esp:RX", "$serialMonitor:TX"],
  ["valve:V+", "esp:5V"],
  ["valve:GND", "esp:GND.1"],
  ["led1:C", "r1:1"],
  ["r1:2", "esp:GND.2"],
  ["bz1:1", "esp:GND.2"],
])
  wired(...pair);
assert.equal(nets.size, 45);
for (const s of [
  "{15,25,27,26}",
  "LED=2, PIEZO=4, TRIM=33, SURFACE=34, SD_CS=13",
  "BTN_PHASE=32, BTN_MODE=14, BTN_ACTION=16",
  "Wire.begin(21,22)",
  "SPI.begin(18,19,23,SD_CS)",
])
  assert(ino.replace(/\s+/g, "").includes(s.replace(/\s+/g, "")));
assert(!ino.includes("setInsecure"));
assert.match(
  ino,
  /^const char\* websocketToken = "";[ \t]*\/\//m,
  "Never commit a device token",
);
assert.match(ino, /startLink\(websocketToken, false\)/);
console.log(
  "All 45 intended connections, component IDs and firmware pin assignments checked.",
);
