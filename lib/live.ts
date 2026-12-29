import { SERIAL_TEST_DEVICE, type Point } from "./types";

// Three missed two-second transmissions, plus a small allowance for jitter.
export const FRESH_MS = 6500;
export function isFresh(received: number, now: number) {
  return (
    Number.isFinite(received) && received <= now && now - received <= FRESH_MS
  );
}

export function isSensorReading(p: Point) {
  return (
    p.mode === "sensors" && !!p.board && p.board.device !== SERIAL_TEST_DEVICE
  );
}

// The public view never hydrates a chart from previous samples. A subscriber
// can join mid-run and start with the current reading, then accumulate its own.
export function liveWindow(rows: Point[], now: number) {
  const latest = rows.at(-1);
  return latest && isFresh(latest.t, now) ? [latest] : [];
}

export function appendReading(rows: Point[], next: Point) {
  const prev = rows.at(-1);
  if (!prev) return [next];
  if (next.t < prev.t || next.id === prev.id) return rows;
  if (
    prev.board &&
    next.board &&
    prev.board.boot === next.board.boot &&
    prev.board.device === next.board.device &&
    (next.board.run < prev.board.run || next.board.seq <= prev.board.seq)
  )
    return rows;
  if (prev.session !== next.session || !isFresh(prev.t, next.t)) return [next];
  return [...rows.slice(-599), next];
}
