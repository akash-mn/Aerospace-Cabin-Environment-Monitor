import { boardModes, SERIAL_TEST_DEVICE, type Point } from "./types";

// Wall-clock connection liveness and the age of a simulated measurement
// are independent. Two simulated seconds can take much longer in Wokwi.
export const PING_MS = 5000;
export const PRESENCE_MS = 4 * PING_MS;
export const DELAYED_MS = 15000;
// A new TLS handshake may take several simulated seconds. Only an existing
// viewer may hold its own chart during this time. This is never live data.
export const RECONNECT_MS = 30000;

function remaining(seen: number, now: number, limit: number) {
  // Writer and subscriber may run on different Vercel instances.
  if (!Number.isFinite(seen) || !Number.isFinite(now) || seen > now + 1000)
    return 0;
  return Math.max(0, limit - Math.max(0, now - seen));
}

export function remainingPresence(seen: number, now: number) {
  return remaining(seen, now, PRESENCE_MS);
}

export function remainingReconnect(
  current: Point | undefined,
  session: string,
  interruptedAt: number,
  now: number,
) {
  if (
    !current ||
    current.session !== session ||
    current.t > interruptedAt + 1000
  )
    return 0;
  return remaining(interruptedAt, now, RECONNECT_MS);
}

// Authenticated Wokwi buttons change the run, not the device connection.
// Lab-only scenarios and one-shot serial imports stay off the public stream.
export function isLiveReading(p: Point) {
  return (
    !!p.board &&
    p.board.device !== SERIAL_TEST_DEVICE &&
    boardModes.some((mode) => mode === p.mode)
  );
}

export function isSensorReading(p: Point) {
  return p.mode === "sensors" && isLiveReading(p);
}

// The public view never hydrates a chart from previous samples. A subscriber
// can join mid-run and start with the current reading, then accumulate its own.
export function liveWindow(rows: Point[], now: number, seen?: number) {
  const latest = rows.at(-1);
  if (!latest || !Number.isFinite(latest.t)) return [];
  const proof = seen ?? latest.t;
  return latest.t <= proof && remainingPresence(proof, now) ? [latest] : [];
}

export function newerReading(prev: Point, next: Point) {
  if (next.t < prev.t || next.id === prev.id) return false;
  if (
    prev.board &&
    next.board &&
    prev.board.boot === next.board.boot &&
    prev.board.device === next.board.device &&
    (next.board.run < prev.board.run || next.board.seq <= prev.board.seq)
  )
    return false;
  return true;
}

export function appendReading(rows: Point[], next: Point) {
  const prev = rows.at(-1);
  if (!prev) return [next];
  if (!newerReading(prev, next)) return rows;
  if (prev.session !== next.session) return [next];
  return [...rows.slice(-599), next];
}
