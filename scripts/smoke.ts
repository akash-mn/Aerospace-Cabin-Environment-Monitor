// Sends one simulated sample twice to the loopback app. Use a dedicated test database.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import sample from "../tests/fixture.json";
async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const key = process.env.AERO_DEVICE_TOKEN || process.env.TELEMETRY_WS_TOKEN;
  const reader = process.env.AERO_READ_TOKEN;
  assert(key && reader, "Configure distinct device and reader keys");
  for (const url of [process.env.REDIS_URL, process.env.DATABASE_URL])
    assert(
      url && ["127.0.0.1", "localhost"].includes(new URL(url).hostname),
      "Use dedicated loopback stores",
    );
  assert(
    process.env.ALERT_SIMULATIONS !== "true",
    "Disable outbound scenario notifications first",
  );
  const base = "127.0.0.1:" + Number(process.env.PORT || 3000);
  const body = {
    ...sample,
    device: "smoke",
    boot: randomBytes(8).toString("hex"),
  };
  const session = [body.device, body.boot, body.run].join(":");
  const socket = new WebSocket("ws://" + base + "/api/aerosense/ws");
  const replies: string[] = [];
  socket.on("message", (s) => replies.push(s.toString()));
  socket.on("error", () => replies.push("error"));
  async function exchange(frame: object, expected: string) {
    socket.send(JSON.stringify(frame));
    for (let n = 0; n < 200 && !replies.length; n++) await sleep(50);
    assert.equal(replies.shift(), expected);
  }
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    await exchange({ type: "auth", token: key }, "AUTH_OK");
    await exchange(body, "ACK " + body.seq);
    await sleep(650);
    await exchange(body, "ACK " + body.seq);
    const result = await fetch(
      "http://" + base + "/api/history?session=" + encodeURIComponent(session),
      { headers: { Authorization: "Bearer " + reader } },
    );
    assert.equal(result.status, 200);
    const rows = await result.json();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].probes[2].temp, 26);
    console.log("Local v2 telemetry archived exactly once. Test run", session);
  } finally {
    socket.terminate();
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
