# Cabin ECS Monitor

The Wokwi ESP32 sends temperature, humidity, and dew point directly to the dashboard over WSS. The Vercel WebSocket route uses Upstash Redis Streams to share recent readings between function instances. Readings are not stored in browser local storage.

## Configure Vercel and Upstash

1. Add **Upstash Redis** from the Vercel Marketplace to this Vercel project. The integration provides `REDIS_URL`.
2. Link this workspace to the Vercel project and pull its environment:

   ```bash
   npx vercel link
   npx vercel env pull .env.local
   ```

3. Generate a shared device token:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. Add the generated value as `TELEMETRY_WS_TOKEN` in `.env.local` and in the Vercel project's environment variables. Copy the same value into `websocketToken` in the Wokwi sketch. Keep the Wokwi project private; never commit or share the token.
5. Redeploy after setting the Vercel environment variables.

## Configure Wokwi

1. Copy [wokwi/sketch.ino](./wokwi/sketch.ino) into your Wokwi project's `sketch.ino`.
2. In `websocketHost`, set your deployed Vercel hostname only, without `https://` or a trailing slash (for example, `my-cabin-monitor.vercel.app`).
3. Set `websocketToken` to the same token configured above.
4. Add the libraries from [wokwi/libraries.txt](./wokwi/libraries.txt). In Library Manager, search for and add **WebSockets** (the option shown in the Wokwi screenshot).
5. Start the Wokwi simulation and open the deployed Vercel dashboard.

The device connects to `wss://<vercel-host>/api/ws`. The browser connects to the same route and receives live updates. Vercel may close a WebSocket when its function reaches the configured duration; the dashboard and device reconnect automatically. Upstash Redis keeps the latest 60 readings available across function instances.

## Local development

`next dev` can preview the UI, but it does not support Vercel's WebSocket upgrade API. For local WebSocket testing, link the Vercel project, pull `REDIS_URL`, set `TELEMETRY_WS_TOKEN`, then run:

```bash
npm run dev:vercel
```

## Deploy

Deploy this Next.js app to Vercel as usual. The Upstash Redis integration and `TELEMETRY_WS_TOKEN` must be configured for the WebSocket route to accept connections.
