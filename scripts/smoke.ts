// Sends one simulated sample twice to the loopback app. Use a dedicated test database.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import sample from "../tests/fixture.json";
async function main() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const key = process.env.AERO_DEVICE_TOKEN;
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
  const endpoint = "ws://" + base + "/api/aerosense/ws";
  const history =
    "http://" + base + "/api/history?session=" + encodeURIComponent(session);
  const auth = { headers: { Authorization: "Bearer " + reader } };
  async function expectDenied(first: object) {
    const client = new WebSocket(endpoint);
    const responses: string[] = [];
    const deadline = setTimeout(() => client.terminate(), 5000);
    try {
      const code = await new Promise<number>((resolve, reject) => {
        client.once("error", reject);
        client.once("close", resolve);
        client.on("message", (frame) => responses.push(frame.toString()));
        client.once("open", () => {
          client.send(JSON.stringify(first));
          // A second packet in the same burst must not reach storage.
          client.send(JSON.stringify(body));
        });
      });
      assert.equal(code, 1008);
      assert.deepEqual(responses, ["AUTH_ERROR"]);
    } finally {
      clearTimeout(deadline);
      client.terminate();
    }
  }
  async function liveCount(tryWrite = false) {
    const client = new WebSocket(endpoint);
    const deadline = setTimeout(() => client.terminate(), 5000);
    try {
      const frame = await new Promise<string>((resolve, reject) => {
        client.once("open", () =>
          client.send(JSON.stringify({ type: "subscribe" })),
        );
        client.once("error", reject);
        client.once("close", () =>
          reject(new Error("Reader disconnected before snapshot")),
        );
        client.once("message", (msg) => resolve(msg.toString()));
      });
      const snapshot = JSON.parse(frame);
      assert.equal(snapshot.type, "snapshot");
      if (tryWrite) {
        const closed = new Promise<number>((resolve) =>
          client.once("close", resolve),
        );
        client.send(JSON.stringify(body));
        assert.equal(await closed, 1008, "Live subscribers cannot publish");
      }
      return snapshot.readings.filter(
        (p: { session: string }) => p.session === session,
      ).length;
    } finally {
      clearTimeout(deadline);
      client.terminate();
    }
  }
  await expectDenied({ type: "auth" });
  await expectDenied({ type: "auth", token: randomBytes(32).toString("hex") });
  await expectDenied({ type: "auth", token: reader });
  if (process.env.TELEMETRY_WS_TOKEN)
    await expectDenied({ type: "auth", token: process.env.TELEMETRY_WS_TOKEN });
  await expectDenied({ type: "subscribe", token: "" });
  await expectDenied({
    type: "subscribe",
    token: randomBytes(32).toString("hex"),
  });
  await expectDenied({ type: "subscribe", token: key });
  await expectDenied(body);
  assert.equal((await fetch(history)).status, 401);
  assert.equal(
    (await fetch(history, { headers: { Authorization: "Bearer " + key } }))
      .status,
    401,
  );
  assert.equal(await liveCount(true), 0);
  const before = await fetch(history, auth);
  assert.equal(before.status, 200);
  assert.deepEqual(await before.json(), []);
  console.log("Tokenless subscriptions enabled. Unauthorized writes blocked.");
  const socket = new WebSocket(endpoint);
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
    const result = await fetch(history, auth);
    assert.equal(result.status, 200);
    const rows = await result.json();
    assert.equal(rows.length, 1);
    assert.equal(await liveCount(), 1);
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
