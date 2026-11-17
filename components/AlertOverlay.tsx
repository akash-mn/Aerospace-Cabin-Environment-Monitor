"use client";

import { TriangleAlert } from "lucide-react";
import { LIMITS, outOfRange, type CabinStatus, type Reading } from "@/lib/cabin";
import { SlideToConfirm } from "./SlideToConfirm";

export function AlertOverlay({ status, reading, onAck }: { status: CabinStatus; reading: Reading; onAck: () => void }) {
  const tempBad = outOfRange(reading.temp, LIMITS.tempMin, LIMITS.tempMax);
  const humBad = outOfRange(reading.hum, LIMITS.rhMin, LIMITS.rhMax);

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="alert-title" aria-describedby="alert-detail" className="alert-overlay fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-5 sm:p-8">
      <div className="alert-pulse pointer-events-none absolute inset-0" />
      <div className="relative w-full max-w-md py-6 text-center text-white">
        <div className="relative mx-auto grid size-20 place-items-center">
          <span className="alert-ring absolute inset-0 rounded-full bg-red-400/40" />
          <span className="liquid-glass-selected danger relative grid size-20 place-items-center rounded-full">
            <TriangleAlert size={34} />
          </span>
        </div>
        <p className="mt-6 text-sm text-white/70">Cabin warning</p>
        <h2 id="alert-title" className="mt-1 text-4xl leading-[1.05] tracking-tight sm:text-5xl">
          {status.title}
        </h2>
        <p id="alert-detail" className="mx-auto mt-3 max-w-sm text-base text-white/80">
          {status.detail}
        </p>

        <div className="mt-7 grid grid-cols-2 gap-3">
          <Tile label="Temperature" value={reading.temp.toFixed(1)} unit="°C" range={`${LIMITS.tempMin}–${LIMITS.tempMax} °C`} bad={tempBad} />
          <Tile label="Humidity" value={reading.hum.toFixed(1)} unit="%" range={`${LIMITS.rhMin}–${LIMITS.rhMax} %`} bad={humBad} />
        </div>

        <div className="mt-8">
          <SlideToConfirm label="Slide to acknowledge" onConfirm={onAck} />
        </div>
      </div>
    </div>
  );
}

function Tile({ label, value, unit, range, bad }: { label: string; value: string; unit: string; range: string; bad: boolean }) {
  return (
    <div className={`rounded-[28px] p-4 text-left ${bad ? "liquid-glass-selected danger" : "liquid-glass"}`}>
      <p className="text-xs text-white/60">{label}</p>
      <p className="mt-1 text-3xl font-medium tabular-nums">
        {value}
        <span className="ml-0.5 text-sm text-white/60">{unit}</span>
      </p>
      <p className="mt-1 text-xs text-white/50">Safe: {range}</p>
    </div>
  );
}
