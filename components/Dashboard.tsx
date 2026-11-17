"use client";

import { CircleCheck, Droplets, Plane, Thermometer, TriangleAlert, Volume2, VolumeX, Waves, WifiOff } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useAlarm } from "@/hooks/useAlarm";
import { useTelemetry, type Mode } from "@/hooks/useTelemetry";
import { LIMITS, evaluate, fmtTime, outOfRange } from "@/lib/cabin";
import { AlertOverlay } from "./AlertOverlay";
import { GaugeCard } from "./Gauge";
import { TrendChart } from "./TrendChart";

const BG =
  "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20260704_143500_a76b8e64-2c69-4683-80e7-2bb060a921d6.png&w=1280&q=85";

const STALE_MS = 15_000;
const d = (delay: string) => ({ "--d": delay }) as CSSProperties;

export default function Dashboard() {
  const { readings, mode, error } = useTelemetry();
  const [sound, setSound] = useState(true);
  const [ack, setAck] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const latest = readings[readings.length - 1];
  const status = useMemo(() => (latest ? evaluate(latest.temp, latest.hum) : null), [latest]);
  const stale = mode === "live" && !!latest && now > 0 && now - latest.t > STALE_MS;

  // Acknowledged alerts stay quiet until the cabin returns to nominal or the cause changes.
  useEffect(() => {
    if (status && !status.alert) setAck(null);
  }, [status]);

  const overlay = !!status?.alert && ack !== status.code && !stale && mode === "live";
  useAlarm(overlay, sound);

  useEffect(() => {
    document.title = overlay && status ? `Warning: ${status.title} | Cabin ECS` : "Cabin ECS Monitor";
  }, [overlay, status]);

  const events = useMemo(() => readings.filter((r) => evaluate(r.temp, r.hum).alert).slice(-6).reverse(), [readings]);

  return (
    <>
      <div aria-hidden className="fixed inset-0 overflow-hidden bg-[#8a9aaa]">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url("${BG}")`, filter: "blur(12px)", transform: "scale(1.1)" }} />
        <div className="absolute inset-0 bg-[#8a9aaa]/30" />
        <div className="absolute inset-x-0 top-0 h-[60vh]" style={{ background: "radial-gradient(ellipse at 50% 0%, rgba(220,200,80,0.38) 0%, rgba(180,160,40,0.14) 40%, transparent 70%)" }} />
      </div>

      <main className="relative z-10 mx-auto w-full max-w-6xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10">
        <header className="fade-up flex flex-wrap items-center justify-between gap-3" style={d("0.1s")}>
          <div className="liquid-glass inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium text-white/90">
            <Plane size={12} className="text-white/80" />
            Cabin ECS Monitor
          </div>
          <div className="flex items-center gap-2">
            <SourceChip mode={mode} stale={stale} />
            <button
              onClick={() => setSound((s) => !s)}
              aria-label={sound ? "Mute alarm sound" : "Enable alarm sound"}
              aria-pressed={sound}
              className="liquid-glass grid size-10 place-items-center rounded-full text-white/80 transition-colors hover:text-white"
            >
              {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
            </button>
          </div>
        </header>

        <section className="fade-up mt-8 sm:mt-12" style={d("0.25s")}>
          <p className="text-sm text-white/60">{latest ? `Last reading at ${fmtTime(latest.t)}` : "Connecting to telemetry"}</p>
          <h1 className="mt-2 max-w-3xl text-[28px] leading-[1.05] tracking-tight text-white sm:text-5xl">
            {!status ? "Waiting for the first reading" : status.alert ? status.title : "All cabin parameters are nominal"}
          </h1>
          {status && (
            <div className={`mt-4 inline-flex max-w-full items-center gap-2 rounded-full px-4 py-2.5 text-sm ${status.alert ? "liquid-glass-selected danger text-red-100" : "liquid-glass text-white/90"}`}>
              {status.alert ? <TriangleAlert size={16} className="shrink-0" /> : <CircleCheck size={16} className="shrink-0 text-emerald-300" />}
              <span className="truncate">{status.detail}</span>
            </div>
          )}
          {error && <p className="mt-3 text-sm text-amber-100">{error}</p>}
        </section>

        {latest && (
          <>
            <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
              <GaugeCard
                label="Temperature"
                value={latest.temp}
                unit="°C"
                min={10}
                max={35}
                safe={[LIMITS.tempMin, LIMITS.tempMax]}
                danger={outOfRange(latest.temp, LIMITS.tempMin, LIMITS.tempMax)}
                icon={<Thermometer size={14} />}
                status={outOfRange(latest.temp, LIMITS.tempMin, LIMITS.tempMax) ? (latest.temp > LIMITS.tempMax ? "Too hot" : "Too cold") : "In range"}
                note={`Safe ${LIMITS.tempMin}–${LIMITS.tempMax} °C`}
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
                status={outOfRange(latest.hum, LIMITS.rhMin, LIMITS.rhMax) ? (latest.hum > LIMITS.rhMax ? "Too humid" : "Too dry") : "In range"}
                note={`Safe ${LIMITS.rhMin}–${LIMITS.rhMax} %`}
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
                status="Calculated"
                note={`${(latest.temp - latest.dew).toFixed(1)} °C below cabin temperature`}
                delay="0.56s"
              />
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-2">
              <TrendChart id="temp" title="Temperature" unit="°C" color="#ffd36b" dataKey="temp" data={readings} safe={[LIMITS.tempMin, LIMITS.tempMax]} delay="0.64s" />
              <TrendChart id="hum" title="Relative humidity" unit="%" color="#9fd8ff" dataKey="hum" data={readings} safe={[LIMITS.rhMin, LIMITS.rhMax]} delay="0.7s" />
              <TrendChart id="dew" title="Dew point" unit="°C" color="#ffffff" dataKey="dew" data={readings} delay="0.76s" className="lg:col-span-2" />
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-3">
              <section className="fade-up liquid-glass rounded-[32px] p-5" style={d("0.85s")}>
                <h2 className="text-base font-medium text-white">Recent alerts</h2>
                {events.length === 0 ? (
                  <p className="mt-3 text-sm text-white/60">No out-of-range readings in the last {readings.length} samples.</p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {events.map((r) => {
                      const s = evaluate(r.temp, r.hum);
                      return (
                        <li key={r.t} className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="text-white">{s.title}</span>
                          <span className="shrink-0 tabular-nums text-white/50">{fmtTime(r.t)}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section className="fade-up liquid-glass rounded-[32px] p-5" style={d("0.9s")}>
                <h2 className="text-base font-medium text-white">Safe limits</h2>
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
                <p className="mt-3 text-xs text-white/50">Same limits as the ESP32 firmware. High humidity risks condensation and corrosion.</p>
              </section>

              <section className="fade-up liquid-glass rounded-[32px] p-5" style={d("0.95s")}>
                <h2 className="text-base font-medium text-white">Data source</h2>
                <p className="mt-1 text-sm text-white/60">
                  Receiving live readings directly from Wokwi over WebSocket. The latest 60 readings stay in server memory and clear when the server restarts.
                </p>
              </section>
            </div>
          </>
        )}

        {!latest && (
          <div className="fade-up liquid-glass mt-8 rounded-[32px] p-6 text-white/70" style={d("0.4s")}>
            {error ?? "Waiting for the first Wokwi reading"}
          </div>
        )}
      </main>

      {overlay && status && latest && <AlertOverlay status={status} reading={latest} onAck={() => setAck(status.code)} />}
    </>
  );
}

function SourceChip({ mode, stale }: { mode: Mode; stale: boolean }) {
  if (stale)
    return (
      <div className="liquid-glass inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium text-amber-100">
        <WifiOff size={12} />
        No new data
      </div>
    );
  if (mode === "offline")
    return (
      <div className="liquid-glass inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium text-amber-100">
        <WifiOff size={12} />
        Disconnected
      </div>
    );

  const connecting = mode === "connecting";
  return (
    <div className="liquid-glass inline-flex items-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium text-white/90">
      <span className="relative flex size-2">
        <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-70 ${connecting ? "bg-amber-300" : "bg-emerald-300"}`} />
        <span className={`relative inline-flex size-2 rounded-full ${connecting ? "bg-amber-300" : "bg-emerald-300"}`} />
      </span>
      {connecting ? "Connecting to Wokwi" : "Live from Wokwi"}
    </div>
  );
}
