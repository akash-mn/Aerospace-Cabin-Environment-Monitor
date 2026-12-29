"use client";

import { SERIAL_TEST_DEVICE } from "@/lib/types";
import {
  CircleCheck,
  Droplets,
  Plane,
  Thermometer,
  TriangleAlert,
  Volume2,
  VolumeX,
  Waves,
  WifiOff,
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useAlarm } from "@/hooks/useAlarm";
import { useTelemetry } from "@/hooks/useTelemetry";
import { LiveCabin, deviceMode } from "./aero/LiveCabin";
import { History } from "./aero/Archive";
import { SensorArchive } from "./aero/SensorArchive";
import { analyze } from "@/lib/analysis";
import {
  describe,
  excursion,
  channels,
  sample,
  fmtTime,
  outOfRange,
} from "@/lib/cabin";
import { AlertOverlay } from "./AlertOverlay";
import { GaugeCard } from "./Gauge";
import { TrendChart } from "./TrendChart";

const BG =
  "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260704_143500_a76b8e64-2c69-4683-80e7-2bb060a921d6.png&w=1280&q=85";

const d = (delay: string) => ({ "--d": delay }) as CSSProperties;

export default function Dashboard() {
  const [channel, select] = useState(0);
  const [sound, setSound] = useState(true);
  const [ack, setAck] = useState("");
  const [history, setHistory] = useState(false);
  const { points, state, config } = useTelemetry();
  const a = useMemo(() => (points.length ? analyze(points) : null), [points]);
  const active = a?.p.legacy ? 0 : channel;
  const readings = useMemo(
    () => points.slice(-60).map((p) => sample(p, active)),
    [points, active],
  );
  const latest = readings.at(-1);
  const status = a ? describe(a) : null;
  const serialTest = a?.p.board?.device === SERIAL_TEST_DEVICE;
  const connected =
    !!a && !serialTest && (state === "Connected" || state === "Delayed");
  const stale = serialTest || state === "Delayed" || state === "Reconnecting";
  const cause = a && status?.alert ? a.p.session + ":" + status.code : "";
  useEffect(() => {
    if (!cause) setAck("");
  }, [cause]);
  const overlay = !!cause && ack !== cause && connected && !stale;
  useAlarm(overlay, sound);
  useEffect(() => {
    document.title =
      overlay && status
        ? "Warning: " + status.title + " | AeroSense"
        : "AeroSense | Cabin ECS Monitor";
  }, [overlay, status?.title]);
  const events = useMemo(
    () =>
      points
        .slice(-60)
        .flatMap((p) => {
          const v = excursion(p);
          if (v)
            return [
              {
                id: p.id,
                t: p.t,
                title: v.title,
                probe: p.legacy ? "" : v.detail.split(" · ")[0],
              },
            ];
          if (p.board && p.board.status !== "IN DEMO BAND")
            return [{ id: p.id, t: p.t, title: p.board.status, probe: "" }];
          return [];
        })
        .slice(-6)
        .reverse(),
    [points],
  );
  const l = a?.p.limits;
  const LIMITS = l
    ? { tempMin: l.minC, tempMax: l.maxC, rhMin: l.minRH, rhMax: l.maxRH }
    : null;
  return (
    <>
      <div aria-hidden className="fixed inset-0 overflow-hidden bg-[#8a9aaa]">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: `url("${BG}")`,
            filter: "blur(12px)",
            transform: "scale(1.1)",
          }}
        />
        <div className="absolute inset-0 bg-[#8a9aaa]/30" />
        <div
          className="absolute inset-x-0 top-0 h-[60vh]"
          style={{
            background:
              "radial-gradient(ellipse at 50% 0%, rgba(220,200,80,0.38) 0%, rgba(180,160,40,0.14) 40%, transparent 70%)",
          }}
        />
      </div>

      <main className="relative z-10 mx-auto w-full max-w-6xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10">
        <header
          className="fade-up flex flex-wrap items-center justify-between gap-3"
          style={d("0.1s")}
        >
          <div className="flex flex-wrap items-center gap-2">
            <SourceChip
              connected={connected}
              reconnecting={state === "Reconnecting" && !!a}
            />
            <div className="liquid-glass inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium text-white/90">
              <Plane size={12} className="text-white/80" />
              <span>
                AeroSense
                <span className="hidden sm:inline"> · Cabin ECS Monitor</span>
              </span>
            </div>
          </div>
          <button
            onClick={() => setSound((s) => !s)}
            aria-label={sound ? "Mute alarm sound" : "Enable alarm sound"}
            aria-pressed={sound}
            className="liquid-glass grid size-10 place-items-center rounded-full text-white/80 transition-colors hover:text-white"
          >
            {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        </header>

        <section className="fade-up mt-8 sm:mt-12" style={d("0.25s")}>
          <p className="text-sm text-white/60">
            {latest
              ? `Last reading at ${fmtTime(latest.t)}`
              : "ESP32 telemetry"}
          </p>
          <h1 className="mt-2 max-w-3xl text-[28px] leading-[1.05] tracking-tight text-white sm:text-5xl">
            {!status
              ? "Waiting for the first reading"
              : serialTest
                ? "Wokwi serial test"
                : state === "Reconnecting"
                  ? "Reconnecting to Wokwi"
                  : stale
                    ? "Waiting for the next sensor update"
                    : status.title}
          </h1>
          {status && !stale && (
            <div
              className={`mt-4 inline-flex max-w-full items-center gap-2 rounded-full px-4 py-2.5 text-sm ${status.alert ? "liquid-glass-selected danger text-red-100" : "liquid-glass text-white/90"}`}
            >
              {status.code !== "NOMINAL" ? (
                <TriangleAlert size={16} className="shrink-0" />
              ) : (
                <CircleCheck size={16} className="shrink-0 text-emerald-300" />
              )}
              <span className="truncate">{status.detail}</span>
            </div>
          )}
          {stale && !serialTest && (
            <p role="status" className="mt-3 text-sm text-amber-100">
              Showing the last reading from this run. Forecasts and alarms are
              paused.
            </p>
          )}
          {serialTest && (
            <p role="status" className="mt-3 text-sm text-amber-100">
              Manual sample received. Waiting for a live ESP32 connection.
            </p>
          )}
        </section>

        {latest && a && LIMITS && (
          <section
            key={
              a.p.board ? a.p.board.device + ":" + a.p.board.boot : a.p.session
            }
            aria-label="Current readings"
          >
            {!a.p.legacy && (
              <div className="aero row mt-6">
                <div className="switch" role="group" aria-label="Gauge channel">
                  {channels.map((name, i) => (
                    <button
                      key={name}
                      className={active === i ? "on" : ""}
                      aria-pressed={active === i}
                      onClick={() => select(i)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <span className="text-sm text-white/80">
                  {deviceMode(a)} · {a.p.phase} · {a.p.sec} s
                </span>
              </div>
            )}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
              <GaugeCard
                label="Temperature"
                value={latest.temp}
                unit="°C"
                min={10}
                max={35}
                safe={[LIMITS.tempMin, LIMITS.tempMax]}
                danger={outOfRange(latest.temp, LIMITS.tempMin, LIMITS.tempMax)}
                icon={<Thermometer size={14} />}
                status={
                  latest.temp == null
                    ? "Unavailable"
                    : stale
                      ? "Last received"
                      : outOfRange(latest.temp, LIMITS.tempMin, LIMITS.tempMax)
                        ? latest.temp > LIMITS.tempMax
                          ? "Too hot"
                          : "Too cold"
                        : "In range"
                }
                note={`Target ${LIMITS.tempMin}–${LIMITS.tempMax} °C`}
                delay="0.4s"
              />
              <GaugeCard
                label="Relative humidity"
                value={latest.hum}
                unit="%"
                min={0}
                max={100}
                safe={[LIMITS.rhMin, LIMITS.rhMax]}
                danger={outOfRange(latest.hum, LIMITS.rhMin, LIMITS.rhMax)}
                icon={<Droplets size={14} />}
                status={
                  latest.hum == null
                    ? "Unavailable"
                    : stale
                      ? "Last received"
                      : outOfRange(latest.hum, LIMITS.rhMin, LIMITS.rhMax)
                        ? latest.hum > LIMITS.rhMax
                          ? "Too humid"
                          : "Too dry"
                        : "In range"
                }
                note={`Target ${LIMITS.rhMin}–${LIMITS.rhMax} %`}
                delay="0.48s"
              />
              <GaugeCard
                label="Dew point"
                value={latest.dew}
                unit="°C"
                min={-20}
                max={30}
                danger={false}
                icon={<Waves size={14} />}
                status={
                  latest.dew == null
                    ? "Unavailable"
                    : stale
                      ? "Last received"
                      : "Calculated"
                }
                note={
                  latest.temp == null || latest.dew == null
                    ? "No valid dew point"
                    : `${(latest.temp - latest.dew).toFixed(1)} °C below cabin temperature`
                }
                delay="0.56s"
              />
            </div>

            <LiveCabin
              a={a}
              channel={active}
              select={select}
              copilot={!!config?.copilot}
              stale={stale}
            />
            <div
              key={a.p.session + ":" + active}
              className="mt-3 grid grid-cols-1 gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-2"
            >
              <TrendChart
                id="temp"
                title="Temperature"
                unit="°C"
                color="#ffd36b"
                dataKey="temp"
                data={readings}
                safe={[LIMITS.tempMin, LIMITS.tempMax]}
                delay="0.64s"
              />
              <TrendChart
                id="hum"
                title="Relative humidity"
                unit="%"
                color="#9fd8ff"
                dataKey="hum"
                data={readings}
                safe={[LIMITS.rhMin, LIMITS.rhMax]}
                delay="0.7s"
              />
              <TrendChart
                id="dew"
                title="Dew point"
                unit="°C"
                color="#ffffff"
                dataKey="dew"
                data={readings}
                delay="0.76s"
                className="lg:col-span-2"
              />
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-3">
              <section
                className="fade-up liquid-glass rounded-[32px] p-5"
                style={d("0.85s")}
              >
                <h2 className="text-base font-medium text-white">
                  Recent alerts
                </h2>
                {events.length === 0 ? (
                  <p className="mt-3 text-sm text-white/60">
                    No out-of-range readings in the last {readings.length}{" "}
                    samples.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {events.map((r) => {
                      return (
                        <li
                          key={r.id}
                          className="flex items-baseline justify-between gap-3 text-sm"
                        >
                          <span className="text-white">
                            {r.probe ? r.probe + " · " : ""}
                            {r.title}
                          </span>
                          <span className="shrink-0 tabular-nums text-white/50">
                            {fmtTime(r.t)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section
                className="fade-up liquid-glass rounded-[32px] p-5"
                style={d("0.9s")}
              >
                <h2 className="text-base font-medium text-white">
                  Project limits
                </h2>
                <dl className="mt-3 space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-white/60">Temperature</dt>
                    <dd className="tabular-nums text-white">
                      {LIMITS.tempMin} to {LIMITS.tempMax} °C
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-white/60">Relative humidity</dt>
                    <dd className="tabular-nums text-white">
                      {LIMITS.rhMin} to {LIMITS.rhMax} %
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-white/50">
                  Thresholds follow the current ESP32 flight phase. They are
                  project settings.
                </p>
              </section>

              <section
                className="fade-up liquid-glass rounded-[32px] p-5"
                style={d("0.95s")}
              >
                <h2 className="text-base font-medium text-white">
                  Data source
                </h2>
                <p className="mt-1 text-sm text-white/60">
                  {serialTest
                    ? "Manual serial test"
                    : stale
                      ? "Last received"
                      : "Live"}{" "}
                  · Wokwi WebSocket · {a.p.board?.device ?? "ESP32"} ·{" "}
                  {deviceMode(a)}. Charts show the last {readings.length}{" "}
                  samples.{" "}
                  {config?.archive
                    ? "PostgreSQL archive configured."
                    : "Redis only."}
                </p>
              </section>
            </div>
          </section>
        )}

        {!latest && state === "Device feed unconfigured" && (
          <p className="mt-3 text-sm text-amber-100">
            Check the server’s Redis and ESP32 settings.
          </p>
        )}
        {!latest &&
          (state === "Status unavailable" || state === "Disconnected") && (
            <p className="mt-3 text-sm text-amber-100">
              Can’t reach the telemetry server. Retrying automatically.
            </p>
          )}
        {config?.archive && <SensorArchive />}
        {config?.history && (
          <div className="aero mt-5">
            <button
              className="btn mb-3"
              aria-expanded={history}
              onClick={() => setHistory(!history)}
            >
              {history ? "Close archive" : "Browse recorded runs"}
            </button>
            {history && <History />}
          </div>
        )}
      </main>

      {overlay && status && latest && (
        <AlertOverlay
          key={cause}
          status={status}
          scenario={a && a.p.mode !== "sensors" ? deviceMode(a) : undefined}
          onAck={() => setAck(cause)}
        />
      )}
    </>
  );
}

function SourceChip({
  connected,
  reconnecting,
}: {
  connected: boolean;
  reconnecting: boolean;
}) {
  return (
    <div
      role="status"
      aria-label="ESP32 connection"
      className={`liquid-glass inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium ${connected ? "text-white/90" : "text-amber-100"}`}
    >
      {connected ? (
        <span className="relative flex size-2" aria-hidden>
          <span className="absolute inline-flex size-full rounded-full bg-emerald-300 opacity-70 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-300" />
        </span>
      ) : (
        <WifiOff size={12} aria-hidden />
      )}
      {connected ? "Connected" : reconnecting ? "Reconnecting" : "Disconnected"}
    </div>
  );
}
