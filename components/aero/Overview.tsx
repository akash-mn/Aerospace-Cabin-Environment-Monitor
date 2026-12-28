export const num = (value: number | null | undefined, d = 1) =>
  value == null ? "—" : value.toFixed(d);
export const degree = (t: number | null | undefined, f: boolean, d = 1) =>
  t == null ? "—" : num(f ? t * 1.8 + 32 : t, d) + "°" + (f ? "F" : "C");
export const timeText = (s: number | null | undefined) =>
  s == null ? "—" : s < 60 ? s + " s" : +(s / 60).toFixed(1) + " min";
