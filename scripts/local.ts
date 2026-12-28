import { createServer } from "node:http";
import next from "next";
import { WebSocketServer } from "ws";
import { registerTelemetrySocket } from "../lib/telemetry";
import { existsSync } from "node:fs";
import { enabled } from "../lib/server/access";
async function serve() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const port = Number(process.env.PORT || 3000);
  const app = next({ dev: false, hostname: "127.0.0.1", port });
  await app.prepare();
  const handle = app.getRequestHandler();
  const ws = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const server = createServer((req, res) => {
    // Keep Next's automatic upgrade listener separate from the device endpoint.
    if (req.url === "/api/ws" || req.url === "/api/aerosense/ws") {
      res.writeHead(426);
      res.end();
      return;
    }
    void handle(req, res);
  });
  server.on("upgrade", (req, socket, head) => {
    const v =
      req.url === "/api/ws" ? 1 : req.url === "/api/aerosense/ws" ? 2 : 0;
    if (!v || !enabled()) {
      socket.destroy();
      return;
    }
    ws.handleUpgrade(req, socket, head, (s) => registerTelemetrySocket(s, v));
  });
  server.on("newListener", (event, listener) => {
    if (event === "upgrade" && server.listenerCount("upgrade"))
      queueMicrotask(() => server.removeListener(event, listener));
  });
  server.listen(port, "127.0.0.1", () =>
    console.log("AeroSense ready on http://127.0.0.1:" + port),
  );
}
serve().catch(() => {
  console.error("Server failed. Check .env.local and run npm run build first.");
  process.exitCode = 1;
});
