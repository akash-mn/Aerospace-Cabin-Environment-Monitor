// The optional public test sends only a read-only subscription. The device key
// and the optional serial test write go exclusively to the local app.
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { WebSocket } from "ws";
import { serialSample, tunnelURL } from "./wokwi-input";
import { validDevice } from "../lib/server/access";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const local =
  "ws://127.0.0.1:" + Number(process.env.PORT || 3000) + "/api/aerosense/ws";

function check(
  target: string,
  writer = false,
  sample?: ReturnType<typeof serialSample>,
) {
  if (writer && target !== local)
    throw Error("Device tests are loopback only.");
  return new Promise<string>((resolve, reject) => {
    const socket = new WebSocket(target, {
      followRedirects: false,
      rejectUnauthorized: true,
      handshakeTimeout: 12000,
      maxPayload: 2_000_000,
    });
    let stage = "WebSocket handshake";
    const timeout = setTimeout(() => fail("timeout"), 18000);
    function fail(detail: string) {
      clearTimeout(timeout);
      reject(Error(stage + " failed (" + detail + ")"));
      socket.terminate();
    }
    function pass(result: string) {
      clearTimeout(timeout);
      resolve(result);
      socket.close();
    }
    socket.once("error", (e: NodeJS.ErrnoException) =>
      fail(e.code || "network error"),
    );
    socket.once("unexpected-response", (_, res) => {
      res.resume();
      fail("HTTP " + res.statusCode);
    });
    socket.once("close", (code) => {
      clearTimeout(timeout);
      reject(Error(stage + " closed (" + code + ")"));
    });
    socket.once("open", () => {
      stage = writer ? "device authentication" : "reader subscription";
      socket.send(
        JSON.stringify(
          writer
            ? { type: "auth", token: process.env.AERO_DEVICE_TOKEN }
            : { type: "subscribe" },
        ),
      );
    });
    socket.on("message", (data) => {
      const msg = data.toString();
      if (msg === "AUTH_ERROR") return fail("access denied");
      if (!writer) {
        try {
          const result = JSON.parse(msg);
          if (result.type === "snapshot" && Array.isArray(result.readings))
            return pass(
              "HTTP 101 + snapshot (" + result.readings.length + " readings)",
            );
        } catch {
          /* Do not log arbitrary response content. */
        }
        return fail("expected a snapshot");
      }
      if (stage === "device authentication" && msg === "AUTH_OK") {
        if (!sample) return pass("AUTH_OK (no reading sent)");
        stage = "serial receipt";
        socket.send(JSON.stringify(sample));
        return;
      }
      if (
        sample &&
        stage === "serial receipt" &&
        (msg === "ACK " + sample.seq || msg === "BUFFERED " + sample.seq)
      )
        return pass(msg + " (serial test)");
      fail("unexpected reply");
    });
  });
}

async function main() {
  const [arg, ...extra] = process.argv.slice(2);
  if (extra.length) throw Error("Expected one hostname or --serial.");
  if (arg === "--serial") {
    if (!process.env.REDIS_URL)
      throw Error("Configure a local REDIS_URL first.");
    for (const value of [process.env.REDIS_URL, process.env.DATABASE_URL]) {
      if (
        value &&
        !["localhost", "127.0.0.1"].includes(new URL(value).hostname)
      )
        throw Error("Use local development stores for the serial test.");
    }
    if (!validDevice(process.env.AERO_DEVICE_TOKEN, 2))
      throw Error("Check AERO_DEVICE_TOKEN.");
    console.log(
      "Paste one fresh sensors-mode JSON line from Wokwi, then press Enter.",
    );
    const lines = createInterface({
      input: process.stdin,
      crlfDelay: Infinity,
    });
    for await (const line of lines) {
      const sample = serialSample(line);
      if (sample) {
        console.log("Local device", await check(local, true, sample));
        return;
      }
      if (process.stdin.isTTY)
        console.log(
          "Need one full sensors JSON line. Use the json command in Wokwi.",
        );
    }
    throw Error("No complete Wokwi sensors frame found. No telemetry sent.");
  }
  const remote = arg && tunnelURL(arg);
  async function report(label: string, url: string, writer = false) {
    try {
      if (writer && !validDevice(process.env.AERO_DEVICE_TOKEN, 2))
        throw Error("Check AERO_DEVICE_TOKEN in .env.local");
      console.log("PASS", label, await check(url, writer));
    } catch (err) {
      console.error("FAIL", label, (err as Error).message);
      process.exitCode = 1;
    }
  }
  await report("Local dashboard", local);
  await report("Local device", local, true);
  if (remote) await report("Cloudflare from this PC", remote);
}
main().catch((e) => {
  console.error(
    e instanceof TypeError ? "Check local server settings." : e.message,
  );
  process.exitCode = 1;
});
