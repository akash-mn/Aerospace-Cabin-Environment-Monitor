import { SERIAL_TEST_DEVICE } from "../types";
import { cache } from "./db";
import type { Point } from "../types";
export async function notify(point: Point) {
  // A manually imported serial check must never page anyone.
  if (point.board?.device === SERIAL_TEST_DEVICE) return;
  const discord = process.env.DISCORD_WEBHOOK_URL;
  const bot = process.env.TELEGRAM_BOT_TOKEN,
    chat = process.env.TELEGRAM_CHAT_ID;
  if (!discord && !(bot && chat)) return;
  if (point.mode !== "sensors" && process.env.ALERT_SIMULATIONS !== "true")
    return;
  const l = point.limits;
  const flags = point.probes.flatMap((p, i) =>
    p &&
    (p.temp > l.maxC || p.temp < l.minC || p.hum > l.maxRH || p.hum < l.minRH)
      ? [
          ["Front", "Mid", "Rear A", "Rear B"][i] +
            " " +
            p.temp +
            " C " +
            p.hum +
            "% RH",
        ]
      : [],
  );
  if (!flags.length) return;
  const key = "aero:notify:" + point.session;
  if (!(await cache().set(key, "1", "EX", 120, "NX"))) return;
  const text =
    "AeroSense | simulated " + point.phase + " | " + flags.join(" / ");
  async function post(url: string, body: object) {
    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw Error("Notification rejected");
  }
  const actions = [];
  if (
    discord &&
    /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[a-zA-Z0-9_.-]+$/.test(
      discord,
    )
  )
    actions.push(
      post(discord, { content: text, allowed_mentions: { parse: [] } }),
    );
  if (bot && chat)
    actions.push(
      post("https://api.telegram.org/bot" + bot + "/sendMessage", {
        chat_id: chat,
        text,
      }),
    );
  await Promise.all(actions);
}
