import { SERIAL_TEST_DEVICE } from "../lib/types";
import { frame } from "../lib/server/frames";

// Only a full JSON line from the four-DHT sketch is eligible. Never infer
// missing readings from the human-readable display or import a replay.
export function serialSample(line: string) {
  const raw = line.trim();
  if (!raw.startsWith("{") || Buffer.byteLength(raw) > 4096) return;
  try {
    const source = JSON.parse(raw);
    if (source?.device !== "aerosense-01" || source?.mode !== "sensors") return;
    if (!frame.safeParse(source).success) return;
    // Validate but retain the original wire shape (including unavailable probes).
    // The separate ID also keeps test imports out of the direct ESP32 run.
    return { ...source, device: SERIAL_TEST_DEVICE };
  } catch {
    return;
  }
}

export function tunnelURL(input: string) {
  const host =
    /^(?:https:\/\/)?([a-z0-9][a-z0-9-]{0,62}\.trycloudflare\.com)\/?$/i.exec(
      input,
    );
  if (!host) throw Error("Use the current xxxxx.trycloudflare.com hostname.");
  return "wss://" + host[1] + "/api/aerosense/ws";
}
