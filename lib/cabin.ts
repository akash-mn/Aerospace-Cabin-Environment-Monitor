// Same limits as the ESP32 firmware (ASHRAE / commercial aviation reference).
export const LIMITS = { tempMin: 18, tempMax: 24, rhMin: 15, rhMax: 60 } as const;

export type Reading = { t: number; temp: number; hum: number; dew: number };

export type CabinStatus = {
  alert: boolean;
  code: "NOMINAL" | "HIGH_TEMP" | "LOW_TEMP" | "HIGH_RH" | "LOW_RH";
  title: string;
  detail: string;
};

// Magnus-Tetens dew point, identical to the firmware.
export function dewPoint(tempC: number, rh: number): number {
  const a = 17.625;
  const b = 243.04;
  const alpha = Math.log(rh / 100) + (a * tempC) / (b + tempC);
  return (b * alpha) / (a - alpha);
}

// Temperature is checked before humidity, as in the firmware.
export function evaluate(temp: number, hum: number): CabinStatus {
  if (temp > LIMITS.tempMax)
    return { alert: true, code: "HIGH_TEMP", title: "Cabin is too hot", detail: `${temp.toFixed(1)} °C is above the ${LIMITS.tempMax} °C limit.` };
  if (temp < LIMITS.tempMin)
    return { alert: true, code: "LOW_TEMP", title: "Cabin is too cold", detail: `${temp.toFixed(1)} °C is below the ${LIMITS.tempMin} °C limit.` };
  if (hum > LIMITS.rhMax)
    return { alert: true, code: "HIGH_RH", title: "Humidity is too high", detail: `${hum.toFixed(1)} % is above the ${LIMITS.rhMax} % limit. Condensation and corrosion risk.` };
  if (hum < LIMITS.rhMin)
    return { alert: true, code: "LOW_RH", title: "Air is too dry", detail: `${hum.toFixed(1)} % is below the ${LIMITS.rhMin} % limit.` };
  return { alert: false, code: "NOMINAL", title: "Cabin nominal", detail: "Temperature and humidity are inside the safe range." };
}

export const outOfRange = (v: number, min: number, max: number) => v < min || v > max;

export const fmtTime = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
