import { upgradeWebSocket } from "@vercel/functions";
import { registerTelemetrySocket } from "@/lib/telemetry";
import { enabled } from "@/lib/server/access";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export function GET(req: Request) {
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket")
    return new Response("WebSocket required", { status: 426 });
  if (!enabled())
    return new Response("Telemetry is not configured", { status: 503 });
  return upgradeWebSocket((ws) => registerTelemetrySocket(ws, 2), {
    maxPayload: 4096,
  });
}
