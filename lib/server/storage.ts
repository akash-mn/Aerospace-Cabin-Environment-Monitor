import { cache, db } from "./db";
import type { Point, RunSummary } from "../types";
export const STREAM = "aerosense:{v2}:recent";
const PENDING = "aerosense:{v2}:pending";
const PAYLOADS = "aerosense:{v2}:buffer";
const append = `
-- Suppress reconnect retransmits before publishing. The SQL primary key is authoritative.
if redis.call("EXISTS",KEYS[4])==1 then return 0 end
local prev=redis.call("HGET",KEYS[3],ARGV[1])
if not prev then
 if ARGV[4]=="yes" and redis.call("ZCARD",KEYS[2])>=10000 then return redis.error_reply("archive backlog full") end
 redis.call("XADD",KEYS[1],"MAXLEN",600,"*","data",ARGV[2])
 if ARGV[4]=="yes" then
   redis.call("ZADD",KEYS[2],ARGV[3],ARGV[1])
   redis.call("HSET",KEYS[3],ARGV[1],ARGV[2])
 end
end
redis.call("SET",KEYS[4],"1","EX",1200)
return 1`;
let retryAfter = 0;
export async function flush() {
  const r = cache();
  const ids = await r.zrange(PENDING, "0", "99");
  if (!ids.length) return;
  const data = await r.hmget(PAYLOADS, ...ids);
  if (data.some((s) => !s)) throw Error("Invalid archive entry");
  await db().query(
    `INSERT INTO aerosense_samples (id,session_id,received_ms,sample)
    SELECT j->>'id', j->>'session',(j->>'t')::bigint,j FROM unnest($1::jsonb[]) AS j
    ON CONFLICT(id) DO NOTHING`,
    [data],
  );
  const result = await r
    .multi()
    .zrem(PENDING, ...ids)
    .hdel(PAYLOADS, ...ids)
    .exec();
  if (!result || result.some(([error]) => error))
    throw new Error("Archive transaction failed");
}
export async function writePoint(point: Point) {
  const archive = !!process.env.DATABASE_URL;
  const r = cache();
  await r.eval(
    append,
    4,
    STREAM,
    PENDING,
    PAYLOADS,
    "aerosense:{v2}:seen:" + (archive ? "pg:" : "redis:") + point.id,
    point.id,
    JSON.stringify(point),
    point.t,
    archive ? "yes" : "no",
  );
  if (!archive) return "cache";
  if (Date.now() < retryAfter) return "pending";
  try {
    await flush();
    return (await r.hexists(PAYLOADS, point.id)) ? "pending" : "stored";
  } catch {
    retryAfter = Date.now() + 15000;
    console.warn(
      "[AeroSense] PostgreSQL write pending. Retrying on next sensor activity.",
    );
    return "pending";
  }
}
export async function pending() {
  return cache().zcard(PENDING);
}
export async function sessions(): Promise<RunSummary[]> {
  const { rows } = await db()
    .query(`SELECT session_id AS session, min(sample->>'mode') AS mode,
    min(received_ms)::float8 AS start, max(received_ms)::float8 AS "end",count(*)::int AS count
    FROM aerosense_samples GROUP BY session_id ORDER BY max(received_ms) DESC LIMIT 100`);
  return rows;
}
export async function readRun(session: string, from: number) {
  const { rows } = await db().query(
    `SELECT sample FROM aerosense_samples WHERE session_id=$1 ORDER BY received_ms,id LIMIT 500 OFFSET $2`,
    [session, from],
  );
  return rows.map((r: { sample: Point }) => r.sample);
}
