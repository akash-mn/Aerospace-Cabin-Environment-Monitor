import type { CSSProperties, ReactNode } from "react";

type Props = {
  label: string;
  value: number | null;
  unit: string;
  min: number;
  max: number;
  safe?: [number, number];
  danger: boolean;
  icon: ReactNode;
  status: string;
  note: string;
  delay: string;
};

const SWEEP = 0.75; // 270 degree gauge
const R = 46;
const R_OUT = 55;
const C = 2 * Math.PI * R;
const C_OUT = 2 * Math.PI * R_OUT;

export function GaugeCard({ label, value, unit, min, max, safe, danger, icon, status, note, delay }: Props) {
  const frac = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  const arc = C * SWEEP;
  const arcOut = C_OUT * SWEEP;
  const p = value == null ? 0 : frac(value);

  return (
    <article
      className={`fade-up flex items-center gap-4 rounded-[32px] p-5 sm:flex-col sm:gap-3 sm:text-center ${
        danger ? "liquid-glass-selected danger" : "liquid-glass"
      }`}
      style={{ "--d": delay } as CSSProperties}
    >
      <div className="relative size-28 shrink-0 sm:size-36">
        <svg viewBox="0 0 120 120" className="size-full rotate-[135deg]" aria-hidden>
          <circle cx="60" cy="60" r={R} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${arc} ${C}`} />
          {safe && (
            <circle
              cx="60"
              cy="60"
              r={R_OUT}
              fill="none"
              stroke="#6ee7a0"
              strokeOpacity="0.8"
              strokeWidth="3"
              strokeDasharray={`0 ${frac(safe[0]) * arcOut} ${(frac(safe[1]) - frac(safe[0])) * arcOut} ${C_OUT}`}
            />
          )}
          <circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke={danger ? "#ff6b72" : "#ffffff"}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${Math.max(0.01, arc * p)} ${C}`}
            style={{ transition: "stroke-dasharray 0.9s cubic-bezier(0.22, 1, 0.36, 1), stroke 0.4s" }}
          />
        </svg>
        <div className="absolute inset-0 grid place-items-center">
          <div className="text-center leading-none">
            <span className="text-3xl font-medium tabular-nums text-white sm:text-4xl">{value?.toFixed(1) ?? "—"}</span>
            <span className="ml-0.5 text-sm text-white/60">{unit}</span>
          </div>
        </div>
      </div>
      <div className="min-w-0 flex-1 sm:flex-none">
        <div className="flex items-center gap-2 text-sm text-white/60 sm:justify-center">
          {icon}
          {label}
        </div>
        <p className={`mt-1 text-lg font-medium ${danger ? "text-red-200" : "text-white"}`}>{status}</p>
        <p className="mt-0.5 text-xs text-white/50">{note}</p>
      </div>
    </article>
  );
}
