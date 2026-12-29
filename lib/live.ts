import type { Point } from "./types";

// Three missed two-second transmissions, plus a small allowance for jitter.
export const FRESH_MS = 6500;

export function isFresh(received: number, now: number) {
  return received <= now && now - received <= FRESH_MS;
}

// A new live viewer must never receive the previous run or an old recording.
// Preserve the current chart window when the dashboard is refreshed mid-run.
export function liveWindow(rows: Point[], now: number) {
  const latest = rows.at(-1);
  if (!latest || !isFresh(latest.t, now)) return [];
  let first = rows.length - 1;
  while (
    first > 0 &&
    rows[first - 1].session === latest.session &&
    isFresh(rows[first - 1].t, rows[first].t)
  )
    first--;
  return rows.slice(first);
}
