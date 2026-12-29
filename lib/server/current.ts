import type Redis from "ioredis";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { FRESH_MS, isFresh } from "../live";
import type { Point } from "../types";
import { cache } from "./db";

// Separate from both the recent archive and the retry queue. A single-entry
// stream wakes readers on every Vercel instance as soon as a sample arrives.
const LIVE = "aerosense:{v2}:live";
const OWNER = "aerosense:{v2}:writer";
type Writer = ReturnType<typeof writer>;
export function writer() {
  return { id: randomUUID(), started: Date.now() };
}
const update = `
local owner = redis.call('HGET', KEYS[2], 'id')
local same = owner == ARGV[1]
if ARGV[3] == '' then
  if not same then return 0 end
  redis.call('DEL', KEYS[2])
else
  if not same and owner and tonumber(redis.call('HGET',KEYS[2],'start')) > tonumber(ARGV[2]) then return 0 end
  -- A reconnect may resend the previous sequence with a new receipt time.
  local seq = redis.call('GET',KEYS[3])
  if seq and tonumber(seq) >= tonumber(ARGV[4]) then return 0 end
  redis.call('SET',KEYS[3],ARGV[4],'EX',1200)
  redis.call('HSET',KEYS[2],'id',ARGV[1],'start',ARGV[2])
  redis.call('PEXPIRE',KEYS[2],ARGV[5])
end
redis.call('XADD',KEYS[1],'MAXLEN',1,'*','data',ARGV[3])
redis.call('PEXPIRE',KEYS[1],ARGV[5])
return 1`;

// Clearing on disconnect is conditional. An old connection closing must not
// clear a newer boot, including across function instance boundaries.
export function publish(link: Writer, point?: Point) {
  return cache().eval(
    update,
    3,
    LIVE,
    OWNER,
    "aerosense:{v2}:live-seq:" + (point?.session ?? "close"),
    link.id,
    link.started,
    point ? JSON.stringify(point) : "",
    point?.board?.seq ?? point?.t ?? 0,
    FRESH_MS,
  );
}

type Row = [string, string[]];
type Listener = (point: Point | null, initial: boolean) => void;
type Viewer = { push: Listener; fail: () => void };
const viewers = new Set<Viewer>();
let active: Redis | undefined;
let latest: Point | null | undefined;

function parse(row?: Row) {
  const data = row?.[1][1];
  if (!data) return null;
  const point: Point = JSON.parse(data);
  return isFresh(point.t, Date.now()) ? point : null;
}

async function follow(redis: Redis) {
  try {
    const [row] = await redis.xrevrange(LIVE, "+", "-", "COUNT", 1);
    if (active !== redis) return;
    let cursor = row?.[0] ?? "0-0";
    latest = parse(row);
    for (const viewer of viewers) viewer.push(latest, true);
    let blocking = true;
    while (active === redis) {
      let next: Row | undefined;
      if (blocking) {
        try {
          const response = await redis.xread(
            "BLOCK",
            2500,
            "STREAMS",
            LIVE,
            cursor,
          );
          next = response?.[0]?.[1]?.[0];
        } catch (e) {
          // Some managed Redis plans disable blocking reads.
          if (
            active !== redis ||
            !(e instanceof Error) ||
            !/unsupported|not supported|not allowed|unknown command|NOPERM|disabled/i.test(
              e.message,
            )
          )
            throw e;
          blocking = false;
          continue;
        }
      } else {
        await sleep(400);
        if (active !== redis) return;
        [next] = await redis.xrange(LIVE, "(" + cursor, "+", "COUNT", 1);
      }
      if (active !== redis || !next) continue;
      cursor = next[0];
      latest = parse(next);
      for (const viewer of viewers) viewer.push(latest, false);
    }
  } catch {
    if (active !== redis) return;
    active = undefined;
    latest = undefined;
    redis.disconnect();
    const failed = [...viewers];
    viewers.clear();
    for (const viewer of failed) viewer.fail();
  }
}

export function watchCurrent(push: Listener, fail: () => void) {
  const viewer = { push, fail };
  if (!active) {
    // A blocking read must never occupy a writer or a database retry connection.
    active = cache().duplicate({
      autoResendUnfulfilledCommands: false,
      retryStrategy: () => null,
    });
    active.on("error", () =>
      console.warn("[AeroSense] Live reader unavailable"),
    );
    void follow(active);
  }
  viewers.add(viewer);
  if (latest !== undefined)
    push(latest && isFresh(latest.t, Date.now()) ? latest : null, true);
  return () => {
    viewers.delete(viewer);
    if (!viewers.size) {
      const conn = active;
      active = undefined;
      latest = undefined;
      conn?.disconnect();
    }
  };
}
