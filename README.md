# AeroSense · Live Wokwi cabin monitor

[Open the Zeta dashboard](https://aerospace-cabin-environment-monitor-zeta.vercel.app/). The live view follows the authenticated Wokwi ESP32. It starts with the four DHT22 sliders and labels board-generated scenarios as **ESP32 test**. Anyone with the link can watch and download the last one to seven days of sensor readings. The dashboard starts empty when the ESP32 is offline. This educational simulation has illustrative limits and no aircraft control or dispatch authority.

## Connect the four-probe board

1. Deploy `review/aerosense-live` with the [Aiven and Redis settings](#aiven-postgresql-and-redis) and a new, simulator-only `AERO_DEVICE_TOKEN`. The device must be able to open the deployed WebSocket without an interactive sign-in. No local server or tunnel is needed for Zeta.
2. Open the [AeroSense ESP32 template in Wokwi](https://wokwi.com/projects/484807065857441793). It contains [sketch.ino](firmware/sketch.ino), [diagram.json](firmware/diagram.json) and [libraries.txt](firmware/libraries.txt) and points directly to Zeta on port 443 at `/api/aerosense/ws`. This project is public. Anyone can run the board offline. Never save a credential in the template.
3. For automatic startup, set `websocketToken` in **your private copy only** to the same new device key. Keep it out of Git, public projects and screenshots. For a shared project, leave the field empty and send `v2 YOUR_DEVICE_TOKEN` once per boot via a private Serial Monitor session. Never enter the device key on the dashboard.
4. Click **Start Simulation**. The board starts in `sensors` mode, joins Wi-Fi, synchronizes time, opens verified TLS and waits for `AUTH_OK`. The first current sample then turns the top-left badge **Connected**. The dashboard opens without a reader token.
5. Adjust any DHT22 slider. Sampling takes place every two **simulated** seconds. Changes arrive on the next capture plus network delay. A slow Wokwi simulation stretches wall-clock time. Select the corresponding channel to see its gauges. The board's P button updates the flight phase.
6. Stopping Wokwi stops new transmissions. A normal WebSocket close clears the dashboard immediately. If the simulator vanishes without a close message, the server may see the same interruption as a network drop. An open dashboard can display **Reconnecting** with this run’s last values for up to 30 seconds after an unexpected close. A silent connection expires after 20 seconds without a sample or heartbeat reply.

## Wokwi controls

| Button | During a simulation |
|---|---|
| Blue (P) | In sensor mode, cycle Ground, Boarding, Climb, Cruise and Descent. Tests use Ground limits. |
| Green (M) | Cycle Sensors, Heat ramp, Probe drift, Shared bias, Signal loss, Transient spike, Trim control and back to Sensors. |
| Yellow (C) | In sensor mode, mark cooling once during a confirmed rear high event. Lower the rear sliders to test recovery. In Trim control, toggle the heat load. The scripted tests run automatically. |

The buttons never request a socket close. On the next capture a new phase or mode starts a fresh chart on the same connection. Probe disagreement or missing rear data can make a measurement unavailable while the board stays connected. Each accelerated test sends its final 20:00 sample, then returns to the sliders at the next capture. Trim control continues until you change modes. Send `sensors` in the Serial Monitor to return directly to the sliders. Public **Sensor archive** CSVs exclude tests.

For a quick check, start Wokwi and wait for `AUTH_OK`. Change a slider, press P, then press M once per sample through all seven modes. Try C twice in Trim control. The badge should stay connected, the load should switch each time and the final mode should show the current DHT22 values. Stop the simulation and confirm the live display clears.

To check a longer demo, run past five minutes and enter `net` in the Serial Monitor. The deployed WebSocket route has a 300-second lifetime. The device and browser reconnect independently. Verify that the sent counter continues rising and that the current phase and mode survive reconnection. The receiver accepts up to four delayed v2 readings together, with a sustained limit of two per second. The live view follows the newest sample.

For archive readiness, check [archive health](https://aerospace-cabin-environment-monitor-zeta.vercel.app/api/archive). If it returns `ca_required`, add the Aiven project's CA certificate as `AIVEN_CA_CERT` in the Vercel environment serving Zeta and redeploy. Look for `DB ACK` in Wokwi and a pending count that drains to zero. `BUFFERED` confirms Redis received a sample while database confirmation is pending.

## Download sensor history

Open **Sensor archive** even while disconnected. Choose **Last 24 hours** or **Last 2 days** through **Last 7 days**, then **Download CSV**. Each day is a rolling 24 hours based on server receipt time. The file includes individual probe values, UTC timestamps and diagnostics from PostgreSQL. Data still queued in Redis is excluded until it syncs. During a PostgreSQL outage, **Download queued CSV** provides a separate, partial export of unsynced slider readings for the selected period. Downloading leaves the queue intact. This limits the public download window without deleting older database rows.

`GET /api/archive` checks PostgreSQL and retries up to 100 pending writes. `GET /api/archive?days=1` through `?days=7` stream saved sensor rows, with HTTP 204 for an empty period. Full session replays remain restricted. The separate live CSV and PDF controls cover the current chart.

The original glass background, gauge colors, chart colors, warning animation, sound toggle and slide-to-acknowledge interaction remain. Front, Mid, Rear A and Rear B select the original gauges and charts. Clicking the aircraft selects the corresponding channel. Temperature and humidity warnings are evaluated across all four probes. A local dew margin at or below zero also raises a warning. Unavailable values appear as a dash. No-data states cannot assert that the cabin is nominal. In **Diagnostics & forecasts** the dashed line is an estimate, separate from measured data. Use a WebGL2 browser for 3D or the automatic floor plan fallback.

## Install

Use Node.js 24 and npm. From the repository root run

~~~sh
npm ci
~~~

## Optional local full stack

Install Docker Compose v2 if you want local databases without configuring your own. Run the following after `npm ci`. The first command generates new private values in `.env.local` and refuses to overwrite an existing file. Keep the first local database password as long as you keep the Docker volume.

~~~sh
npm run setup:local
docker compose --env-file .env.local up -d --wait
npm run migrate
npm run build
npm run local
~~~

This production-build test server listens on 127.0.0.1 port 3000 and supports both WebSocket paths. Use `npm run local` for local sockets. Plain Next dev/start is only for UI and HTTP testing. Adjust `PORT` if required. The generated Docker settings bind Redis and PostgreSQL to loopback. In another terminal run `npm run test:local` to write one tagged test run twice and verify the archive contains one sample. Use the same environment in both terminals and a dedicated test database. It leaves the tagged run available for replay. Stop the server with Ctrl+C and run `docker compose --env-file .env.local down` to stop the services while retaining data.

## Test with Cloudflare on Windows

For an existing checkout with a working `.env.local` file, stop the old server with Ctrl+C. Keep any private configuration and rotate exposed device keys before restarting. In PowerShell at the repository root run

~~~powershell
git switch review/aerosense-live
git pull --ff-only origin review/aerosense-live
docker compose --env-file .env.local up -d --wait
npm run migrate
npm run build
npm run local
~~~

Open [the local dashboard](http://127.0.0.1:3000) on this computer. Leave that terminal running. After installing [cloudflared](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), use a second terminal for a temporary public tunnel.

~~~powershell
cloudflared tunnel --url http://127.0.0.1:3000
~~~

Copy just the generated hostname into the Wokwi sketch's `HOST` setting, for example `your-host.trycloudflare.com`. Omit the protocol, port and path. Keep port 443, TLS verification and `/api/aerosense/ws`. Update the hostname each time the temporary tunnel changes. Keep the tunnel open, restart Wokwi and authenticate as described above. The local server prints **Device authenticated** and then **First reading received**. Check that changing a DHT22 slider in `sensors` mode changes the dashboard.

An **Error** on the Wokwi Wi-Fi icon with `TCP_TLS`, `http=0` and `sent=0` means no telemetry has left the sketch. Save a copy without secrets, stop the simulation and reload Wokwi to reconnect the [public gateway](https://docs.wokwi.com/guides/esp32-wifi). Check the browser network if the error persists. A tunnel exposes the local server but still requires the ESP32 to reach the internet.

## Aiven PostgreSQL and Redis

Aiven PostgreSQL holds the durable archive. Redis provides live distribution across server instances, a bounded recent stream, rate counters and a write buffer. Use a separate Redis TCP service that supports Streams, Lua scripts and transactions. Redis is required for live transport. PostgreSQL is optional for live viewing and required for durable history.

1. Check your Aiven plan and power on the PostgreSQL service if it is stopped. No billing or plan change is part of this project. Obtain the service URI and the project CA certificate in the service overview. See [Aiven certificates](https://aiven.io/docs/platform/concepts/tls-ssl-certificates).
2. Use `.env.example` as the template for a private `.env.local` or your hosting provider's server-only environment. Set `DATABASE_URL` to the complete PostgreSQL URI with the password URL-encoded. The server bundle includes the [public Aiven CA](lib/server/aiven.ts) for Zeta’s specific PostgreSQL host. Leave `AIVEN_CA_CERT` empty for that service. For any other Aiven host, or to rotate the CA, set `AIVEN_CA_CERT` to the full PEM including BEGIN and END lines and redeploy. Both multiline PEM and literal `\n` work. The override takes precedence. The server verifies the certificate and hostname and ignores SSL query overrides.
3. Apply `db/001_telemetry.sql` once via the Aiven SQL editor or `npm run migrate` with a schema owner. First use can also create the table if missing when the configured role has schema creation privileges. For the runtime use a dedicated role with CONNECT, USAGE on the schema and SELECT and INSERT on `aerosense_samples`. Keep the pool limit of three per server instance within your plan's aggregate connection limit.
4. Configure `REDIS_URL` with a `rediss://` connection URI for remote Redis. An HTTP REST URL is incompatible. Use persistence and a no-eviction policy for pending records. No real provider credentials belong in Git, the firmware, a public screenshot or a browser bundle.
5. Rotate exposed secrets. Generate a fresh `AERO_DEVICE_TOKEN` for the v2 board. Only set `TELEMETRY_WS_TOKEN` for legacy boards. For explicit private API access or the isolated `npm run test:local` check, set a distinct `AERO_READ_TOKEN`. Run the following locally once per secret and store each privately.

~~~sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
~~~

The browser receives no credentials. The public feed starts with at most one fresh sample and then streams new readings. Never publish sensitive data to this feed. Full run history and Gemini require separate authorization. For a trusted single-user development machine, `npm run local` authorizes direct same-origin loopback dashboard requests on the server and creates a temporary internal key if the optional key is absent. Use **Browse recorded runs** on the local dashboard to review saved data. Hosted and forwarded dashboards expose the live view and the seven-day sensor export. Keep the original Host and forwarding headers when proxying. A proxy that impersonates a direct loopback request by rewriting Host and removing all forwarding headers is unsafe for this setup.

## Device and hosted installation

Use an **Arduino ESP32** project in Wokwi. Copy `firmware/sketch.ino`, `firmware/diagram.json` and `firmware/libraries.txt` to the corresponding tabs. An ESP-IDF `main.c` project cannot compile this Arduino C++ sketch. The board operates locally even without a network.

Use a public HTTPS host with verified WSS on port 443. The supplied `HOST` targets `aerospace-cabin-environment-monitor-zeta.vercel.app`. Change the hostname before compilation if deploying elsewhere. Configure the server variables, apply the migration and deploy the updated branch before connecting Wokwi. A cloud simulator cannot reach this machine's loopback server. [Vercel WebSockets](https://vercel.com/docs/functions/websockets) use the two Node function routes in this project. The code reconnects across connection limits. Keep an eye on usage and provider quotas.

### Device token and access control

In [sketch.ino](firmware/sketch.ino) the four-probe connection has an explicit setting next to the hostname.

~~~cpp
const char* websocketToken = "";  // Use a NEW token. The old one was shared publicly.
~~~

Use a new random value for `AERO_DEVICE_TOKEN` on the exact deployment receiving telemetry. Redeploy after changing server variables. Remove the exposed key from all deployments and disable the old legacy key if unused. Only use a private, unshared sketch if inserting the same value between the quotes for automatic v2 startup. Firmware source and binaries can expose embedded credentials.

For shared Wokwi projects keep the line empty. Enter `v2 YOUR_DEVICE_TOKEN` in a private Serial Monitor session instead. Authentication is the only application message sent before an exact `AUTH_OK`. A rejection clears pending data, blocks retries for that boot and leaves local monitoring running. Each reconnection needs a fresh handshake. Keys must be unique across the viewer, v2 and legacy roles. The website returns connection and storage acknowledgments to the ESP32. It never forwards other devices’ data to a writer.

In the Wokwi serial monitor use 115200 baud and LF. If the compiled setting is empty, enter one connection command per boot. Replace TOKEN with a fresh write-only demo secret. Never share a serial monitor recording that includes credentials.

| Command | WebSocket path | Environment variable |
| --- | --- | --- |
| `v2 TOKEN` | `/api/aerosense/ws` | `AERO_DEVICE_TOKEN` only |
| `legacy TOKEN` | `/api/ws` | `TELEMETRY_WS_TOKEN` |

`AUTH_OK` confirms authentication. `ACK 25` means sequence 25 reached PostgreSQL. `BUFFERED 25` confirms only Redis. Verify the dashboard, stop sending to test stale detection, then open **Browse recorded runs** locally and inspect a stored run. The loopback test server also accepts front-only legacy and lab frames for display. Missing zones remain unavailable.

### Check a failing ESP32 connection without generating readings

Keep the local server and tunnel running. From another PowerShell terminal in the project, replace the example hostname with the current Quick Tunnel host.

~~~powershell
npm run check:wokwi -- your-host.trycloudflare.com
~~~

The first check subscribes to the loopback WebSocket. The second authenticates a separate local client with `AERO_DEVICE_TOKEN` and closes without sending a measurement. The third subscribes from the PC through the public WSS URL, without sending any credentials. Omit the hostname to test localhost alone. An empty snapshot is a successful subscription. The **Device authenticated** log from this check belongs to the PC. A live ESP32 connection still needs its own `[WS] AUTH_OK` and an increasing `sent` count in Wokwi.

- A local dashboard failure points to the server, socket path or Redis. Run the production build with `npm run local`.
- For a local device rejection, check for a shell variable overriding the file and verify the separate v2 device key. Restart the server after key changes.
- For a tunnel failure with local checks passing, confirm the tunnel forwards to the correct port and still uses the same hostname.
- If all checks pass and the device logs `TCP_TLS_FAILED` with `-29312` and `http=0`, the TLS connection ended before the WebSocket upgrade. The code alone cannot identify which peer or intermediary closed it. Keep certificate verification enabled. For a slow simulation, keep Wokwi in the foreground, close other heavy tabs and retry. Use the Wi-Fi icon to [download a PCAP](https://docs.wokwi.com/guides/esp32-wifi#viewing-wifi-traffic-with-wireshark) if needed. Inspect handshake timing locally and avoid sharing unredacted captures.

### Test one reading from the Wokwi web Serial Monitor

Use a local test instance with loopback stores. Keep the dashboard open at [127.0.0.1](http://127.0.0.1:3000) before sending. If you want to keep the sample on this computer, stop the public tunnel first. The sample reaches the ordinary dashboard feed and is archived separately under `serial-aerosense-01` if PostgreSQL is configured.

1. In Wokwi, leave `websocketToken` empty for this test and run the board. Enter `sensors` and then `json` on separate lines in the Serial Monitor. The sketch can print full frames offline.
2. In another PowerShell terminal run `npm run test:serial`. Copy **one** fresh, complete JSON line starting with `{"type":"telemetry"` from the monitor, paste it at the command's prompt and press Enter. Do not paste a key or a whole project. A short `[sensors ...]` summary lacks the fields required by the receiver.
3. Check for `ACK` or `BUFFERED` and the **Wokwi serial test** label. Only the device ID is changed. No test readings are synthesized. A duplicate sequence in the same run may be suppressed. To test another slider change, run the command again with a new reading.
4. This is a manual check. The CLI uses the v2 key from the local server environment and transmits only after authentication. The dashboard keeps **Disconnected** for manual input and suppresses live alarms and notifications. The next fresh direct device transmission restores normal operation.

### Troubleshoot a dashboard waiting for readings

Open the browser dashboard on the local server, then use the public tunnel hostname only for the ESP32. This makes the device's connection easier to identify in tunnel logs. After starting the board, check that the printed `[WS] Target` matches your current tunnel and ends in `:443/api/aerosense/ws`. The sensor values scroll even when the device is offline.

Send `net` on a line of its own in the Wokwi Serial Monitor. A `[NET]` summary also prints every 15 seconds of simulated time after the network task starts. It contains no token. Use WebSockets 2.7.2 from `firmware/libraries.txt` because the diagnostics read the library's connection state.

| Serial stage | What to check |
| --- | --- |
| `OFFLINE` / `INVALID_HOST` | Start the link with `v2 YOUR_DEVICE_TOKEN`. For a host error, set only the DNS name in `HOST` and restart. |
| `WIFI` / `CLOCK` | The board is waiting for Wi-Fi or time synchronization. |
| `DNS` / `DNS_FAILED` | Verify the tunnel is running and the full hostname resolves through the Wokwi gateway. |
| `TCP_TLS` / `TCP_TLS_FAILED` | The first means connecting. For a failure, record the numeric code and the local TLS error text. Keep certificate verification enabled. |
| `UPGRADE` / `UPGRADE_FAILED` / `UPGRADE_TIMEOUT` | TLS connected. Check the HTTP code, target path and tunnel forwarding to the port used by `npm run local`. HTTP 0 means no status was recorded. |
| `AUTH` / `AUTH_TIMEOUT` / `AUTH_CLOSED` / `AUTH_WRITE_FAILED` | The socket opened. Check the server and wait for `AUTH_OK` from the device session. |
| `AUTH_REJECTED` | Check the device key on this deployment. Restart the simulation to try a corrected value. |
| `AUTHENTICATED` | Check whether `sent` advances in `sensors` mode. A socket write alone does not confirm delivery. |
| `STREAM_CLOSED` / `WRITE_FAILED` | The transport dropped. Look for another `HTTP 101`, `AUTH_OK` and advancing reply counts. Check the Vercel log for `Device socket closed`, its close code and the time since the last frame. |
| `REPLY_TIMEOUT` | The v2 client sent telemetry and received no valid reply for 15 simulated seconds. It reconnects and sends the current reading after reauthentication. |
| `BUFFERED` / `DB_ACK` | The receiver confirmed Redis buffering or PostgreSQL storage respectively. Check that the page and device use the same server and Redis instance if the page is still empty. |

The HTTP and TCP/TLS fields refer to the latest connection attempt. Frame and reply counters cover the current boot. A successful browser subscription or a separate authentication-only test does not publish a measurement.

The board includes four DHT22s, a BMP180, an adjustable simulated surface, an OLED, LED, buzzer, trim servo, microSD and phase/scenario/action buttons. Type `help` for serial controls. `sensors` follows the Wokwi sliders. `ramp`, `drift`, `common`, `gap`, `spike` and `pid` exercise the firmware. Use `phase` or P in sensors mode, `next` or M to cycle modes, `action` or C to mark cooling or switch the simulated load. The servo does not move Wokwi sliders. The manual and PID modes use a two-second period. Accelerated scenarios may transmit a coarser simulated time series. Their firmware event timestamps are authoritative for that run, so rounding and sampling can yield slightly different recovery times from a manually adjusted sensor run.

## Data flow and limitations

- A writer authenticates with `{"type":"auth","token":"TOKEN"}`. The dashboard uses `{"type":"subscribe"}` on `/api/aerosense/ws` for read-only live updates. Legacy or private API readers use `{"type":"subscribe","token":"TOKEN"}`. A supplied invalid key is rejected. See `tests/fixture.json` and `lib/server/frames.ts` for the strict v2 wire format. Frames are capped at 4096 bytes. Device writes are limited to two per second on average per connection. The v2 endpoint allows a pair to arrive together after a network delay. Standard firmware samples every two seconds.
- The hosted live view subscribes to a separate single-entry Redis stream. The server checks idle ESP32 connections with WebSocket pings every five seconds. A matching pong maintains the current session without creating a new measurement or archiving a duplicate. After 15 seconds without a reading, the dashboard keeps the current run visible and pauses forecasts and alarms until a new reading arrives. The v2 board accepts `BUFFERED`, `ACK` and `ARCHIVE_FULL` as proof of a responsive receiver. Client-initiated transport retries use close code 4001.
- During a recoverable device disconnect, Redis replaces live measurements with a temporary marker containing the session ID and interruption time. Only browsers already displaying the affected run keep its chart, with alarms and forecasts paused. Reopening the page starts empty. A newer sequence for the same device, boot and run resumes the chart. No samples are interpolated or replayed across a gap. A new writer supersedes a prior connection, and closing the old socket cannot clear the new run. Archived readings never initialize the live chart.
- Redis retains 600 recent frames across runs. The buffer holds up to 10,000 pending samples when PostgreSQL is configured. Incoming traffic drains batches of 100 and backs off for 15 seconds after a database failure. Run `npm run flush` with both stores configured to drain a quiet backlog. The open dashboard periodically retries pending writes even when the simulation has stopped. Without `DATABASE_URL`, the feed is cache-only with no archive queue.
- A v2 primary key combines device, boot, run and sequence. Redis suppresses recent duplicates for 20 minutes. Database inserts are idempotent. The legacy format lacks sequence IDs. Losing Redis can lose uncommitted readings. The device retains only the newest unsent sample in RAM. A full queue signals `ARCHIVE_FULL` and live updates continue without saving the rejected sample. SD logging is local to the Wokwi session and has no automatic backfill.
- Device runs persist until you manage retention. Monitor storage and archive or delete older records according to your project needs. The UI lists the latest 100 runs and replays up to the last 10,000 samples per run. The original channel charts show 60 samples and the advanced chart shows up to 601. CSV and PDF export the displayed run through the cursor, which can be a partial run. Archived runs never drive the live alarm.
- The dashboard estimates local dew point with Magnus coefficients 17.625 and 243.04. Margin is the supplied surface temperature minus the higher rear dew point. Below 2 °C prompts review. At or below zero condensation is possible. Surface presets are assumptions. No corrosion is measured.
- Only the co-located rear pair are compared for disagreement. A difference over 2.5 °C suppresses temperature fusion. More than 10 percentage points RH suppresses humidity fusion. A single high remains visible. Both probes must exceed the project threshold continuously for 30 s to confirm rear heat. Both must be at least 0.5 °C below it for 30 s to confirm recovery. Pressure altitude is a standard atmosphere estimate.
- Browser trends use elapsed-time Holt smoothing, short-term residual z-scores and transient suppression. A projection assumes the current rate continues. The ESP32 provides its own two-minute rate and a conservative time-to-target watch. The health index is an illustrative scoring rule, never a safety probability.
- The local 19-tree classifier matches five synthetic patterns. It requires 61 valid readings exactly two seconds apart. `scripts/train.py` trains with 1,250 synthetic runs and evaluates 500 separate seeded runs with extra noise. `tests/model-metrics.json` reports macro F1 of 0.976 on that synthetic test only. It gives no measured real-flight accuracy. Python, NumPy and scikit-learn 1.8.0 are needed only for retraining.
- Gemini explanations are optional and user-triggered in Diagnostics & forecasts. Set `GEMINI_API_KEY` and `GEMINI_MODEL` to enable them. The server sends only structured metrics and accepts a bounded JSON summary, a suggested simulation check and a lab note. Requests are limited to three per minute per deployment sharing Redis. Local analysis remains available on failure.
- Optional `DISCORD_WEBHOOK_URL` or `TELEGRAM_BOT_TOKEN` with `TELEGRAM_CHAT_ID` sends best-effort device temperature/RH excursions, throttled to one per session per 120 s. Keep `ALERT_SIMULATIONS=false` to suppress generated device scenarios. Manual slider mode still sends when configured. Archive browsing never sends alerts. Check service costs before enabling external integrations.

## Verification

~~~sh
npm test
npm run typecheck
npm run build
npm run test:firmware
~~~

The last command requires Bash and g++ and checks 45 diagram connections, two mock core branches and the generated firmware replay against the TypeScript receiver. Mock tests supplement the separate Arduino ESP32 compile. Before presenting, repeat the live Wokwi → deployed server → Aiven test with your own secrets, verify alert delivery if enabled, and test the connection-loss behavior.
