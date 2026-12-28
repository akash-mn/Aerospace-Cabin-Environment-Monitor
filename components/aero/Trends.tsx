"use client";
import { useState } from "react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartNoAxesCombined } from "lucide-react";
import type { Analysis } from "@/lib/analysis";
import { clock, names, zones, type Zone } from "@/lib/types";
const palette = ["#6ee7a0", "#9fd8ff", "#ffd36b"];
export function Trends({
  a,
  zone,
  f,
  stale,
}: {
  a: Analysis;
  zone: Zone;
  f: boolean;
  stale: boolean;
}) {
  const [field, setField] = useState<"temp" | "hum" | "dew">("temp");
  const [horizon, setHorizon] = useState(5);
  const unit = field === "hum" ? "%" : f ? "°F" : "°C";
  function value(x?: number | null) {
    return x == null
      ? null
      : +(field !== "hum" && f ? x * 1.8 + 32 : x).toFixed(2);
  }
  const data = a.items.slice(-601).map(({ point, d }) => ({
    sec: point.sec,
    front: value(d.values[0]?.[field]),
    mid: value(d.values[1]?.[field]),
    rear: value(d.values[2]?.[field]),
    forecast: null as number | null,
  }));
  const trend = a.trends[zone],
    show = !stale && field === "temp" && trend.rate != null && horizon > 0;
  if (show) {
    data.at(-1)!.forecast = value(trend.at(0));
    for (let m = 1; m <= horizon; m++)
      data.push({
        sec: a.p.sec + m * 60,
        front: null,
        mid: null,
        rear: null,
        forecast: value(trend.at(m)),
      });
  }
  const limit =
    field === "temp"
      ? a.p.limits.maxC
      : field === "hum"
        ? a.p.limits.maxRH
        : null;
  return (
    <section className="liquid-glass panel chart" data-testid="chart">
      <div className="row">
        <h2>
          <ChartNoAxesCombined />
          Zone trends
        </h2>
        <div className="switch">
          {(["temp", "hum", "dew"] as const).map((t, i) => (
            <button
              key={t}
              onClick={() => setField(t)}
              className={field === t ? "on" : ""}
            >
              {["Temp", "RH", "Dew point"][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="row chartKeys">
        <div className="legend">
          {zones.map((z) => (
            <span key={z}>
              <i style={{ background: palette[z] }} />
              {names[z]}
            </span>
          ))}
          {show && (
            <span>
              <b />
              {names[zone]} forecast
            </span>
          )}
        </div>
        {field === "temp" && (
          <select
            aria-label="Forecast horizon"
            value={horizon}
            onChange={(e) => setHorizon(+e.target.value)}
          >
            <option value="0">Actuals</option>
            <option value="5">+5 min</option>
            <option value="10">+10 min</option>
          </select>
        )}
      </div>
      <div className="plot">
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={1}
          initialDimension={{ width: 700, height: 235 }}
        >
          <LineChart
            data={data}
            margin={{ right: 22, left: 0, top: 14, bottom: 4 }}
          >
            <CartesianGrid
              stroke="rgba(255,255,255,0.14)"
              strokeDasharray="3 5"
              vertical={false}
            />
            <XAxis
              dataKey="sec"
              type="number"
              domain={["dataMin", "dataMax"]}
              tickFormatter={clock}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "rgba(255,255,255,0.7)" }}
              minTickGap={15}
              tickMargin={12}
            />
            <YAxis
              domain={[
                (n: number) => Math.floor(n - 1),
                (n: number) => Math.ceil(n + 0.5),
              ]}
              width={47}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: "rgba(255,255,255,0.7)" }}
              tickFormatter={(x) => Number(x.toFixed(1)) + unit}
            />
            {limit !== null && (
              <ReferenceLine
                y={value(limit)!}
                ifOverflow="extendDomain"
                stroke="#6ee7a0"
                strokeDasharray="5 5"
                label={{
                  position: "insideTopRight",
                  value: "Target " + value(limit) + unit,
                  fill: "#ffffff",
                  fontSize: 11,
                }}
              />
            )}
            <Tooltip
              labelFormatter={(s) => clock(Number(s))}
              contentStyle={{
                border: "1px solid rgba(255,255,255,0.2)",
                background: "rgba(20,28,38,0.78)",
                borderRadius: 10,
                fontSize: 12,
              }}
              cursor={{ stroke: "#ffffff55" }}
            />
            {(["front", "mid", "rear", "forecast"] as const).map((key, i) => (
              <Line
                key={key}
                name={names[i] ?? "Projection"}
                dataKey={key}
                unit={unit}
                stroke={palette[i] ?? "#ffffff"}
                strokeWidth={2.2}
                strokeDasharray={i === 3 ? "5 6" : undefined}
                isAnimationActive={false}
                dot={data.length === 1}
                activeDot={{ r: 4 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
