import { upgradeWebSocket } from "@vercel/functions";
import { registerTelemetrySocket } from "@/lib/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export function GET() {
  if (!process.env.REDIS_URL) {
    return Response.json({ error: "Upstash Redis is not configured. Set REDIS_URL." }, { status: 503 });
  }
  const token = process.env.TELEMETRY_WS_TOKEN;
  if (!token || token.length < 32) {
    return Response.json({ error: "Set TELEMETRY_WS_TOKEN to a random value of at least 32 characters." }, { status: 503 });
  }

  return upgradeWebSocket(registerTelemetrySocket, { maxPayload: 2048 });
}
