"use client";

import type { CSSProperties } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtTime, type Reading } from "@/lib/cabin";

type Props = {
  id: string;
  title: string;
  unit: string;
  color: string;
  dataKey: "temp" | "hum" | "dew";
  data: Reading[];
  safe?: [number, number];
  delay: string;
  className?: string;
};

export function TrendChart({ id, title, unit, color, dataKey, data, safe, delay, className = "" }: Props) {
  const latest = data[data.length - 1]?.[dataKey];

  return (
    <section className={`fade-up liquid-glass min-w-0 rounded-[32px] p-4 sm:p-5 ${className}`} style={{ "--d": delay } as CSSProperties}>
      <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
        <h2 className="text-base font-medium text-white">{title}</h2>
        {latest != null && (
          <span className="text-sm tabular-nums text-white/60">
            {latest.toFixed(1)} {unit}
          </span>
        )}
      </div>
      <div className="h-48 min-w-0 w-full overflow-hidden sm:h-56">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.55} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,0.1)" vertical={false} />
            <XAxis dataKey="t" tickFormatter={(t: number) => fmtTime(t)} tick={{ fill: "rgba(255,255,255,0.55)", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={56} />
            <YAxis
              tick={{ fill: "rgba(255,255,255,0.55)", fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              domain={[
                (min: number) => Math.floor(safe ? Math.min(min, safe[0]) - 1 : min - 1),
                (max: number) => Math.ceil(safe ? Math.max(max, safe[1]) + 1 : max + 1),
              ]}
            />
            {safe && (
              <>
                <ReferenceArea y1={safe[0]} y2={safe[1]} fill="#6ee7a0" fillOpacity={0.1} />
                <ReferenceLine y={safe[0]} stroke="#6ee7a0" strokeOpacity={0.6} strokeDasharray="4 4" />
                <ReferenceLine y={safe[1]} stroke="#6ee7a0" strokeOpacity={0.6} strokeDasharray="4 4" />
              </>
            )}
            <Tooltip
              contentStyle={{ background: "rgba(20,28,38,0.78)", border: "1px solid rgba(255,255,255,0.2)", borderRadius: 16, color: "#fff", backdropFilter: "blur(8px)" }}
              labelStyle={{ color: "rgba(255,255,255,0.6)" }}
              labelFormatter={(t) => fmtTime(Number(t))}
              formatter={(v) => [`${Number(v).toFixed(1)} ${unit}`, title]}
            />
            <Area connectNulls={false} type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2.5} fill={`url(#fill-${id})`} dot={false} activeDot={{ r: 4 }} isAnimationActive animationDuration={900} animationEasing="ease-out" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
