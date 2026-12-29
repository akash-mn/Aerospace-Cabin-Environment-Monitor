import type { IncomingMessage } from "node:http";

// Only the loopback development server runs this check, before Next adds proxy
// headers. Tunnel requests must remain live-only, including host rewrites.
export function localDashboardRequest(
  req: Pick<IncomingMessage, "headers" | "url" | "method">,
  remote: string | undefined,
  port: number,
) {
  const h = req.headers;
  if (
    remote !== "127.0.0.1" ||
    (h.host !== "127.0.0.1:" + port && h.host !== "localhost:" + port) ||
    h["sec-fetch-site"] !== "same-origin" ||
    h["sec-fetch-dest"] !== "empty" ||
    h.authorization !== undefined ||
    Object.keys(h).some((name) =>
      /^(forwarded$|via$|x-forwarded-|x-real-ip$|cf-|ngrok-)/.test(name),
    )
  )
    return false;
  const path = req.url?.split("?")[0];
  const origin = "http://" + h.host;
  if (h.origin !== undefined && h.origin !== origin) return false;
  if (req.method === "POST")
    return path === "/api/ai-diagnose" && h.origin === origin;
  return (
    req.method === "GET" && (path === "/api/history" || path === "/api/status")
  );
}
