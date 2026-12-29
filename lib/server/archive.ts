import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { db } from "./db";
import { SERIAL_TEST_DEVICE, type Point } from "../types";

let ready: Promise<void> | undefined;

async function initialize() {
  const pool = db();
  try {
    await pool.query(
      "SELECT id,session_id,received_ms,sample FROM aerosense_samples LIMIT 0",
    );
  } catch (e) {
    // Only a missing relation permits first-use setup. Never weaken TLS,
    // replace an existing table or treat login/permission errors as a migration.
    if ((e as { code?: string }).code !== "42P01") throw e;
    const sql = await readFile(
      join(process.cwd(), "db/001_telemetry.sql"),
      "utf8",
    );
    const client = await pool.connect();
    try {
      await client.query(sql);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
}

export function ensureArchive() {
  return (ready ??= initialize().catch((e) => {
    ready = undefined;
    throw e;
  }));
}

// Safe to report without exposing Aiven URLs, credentials, queries or certificates.
export function archiveIssue(e: unknown) {
  const code = (e as { code?: string })?.code;
  if (e instanceof Error && e.message === "Missing AIVEN_CA_CERT")
    return "ca_required";
  if (code === "28P01" || code === "28000") return "database_auth";
  if (code === "42501") return "database_permissions";
  if (code === "42P01" || code === "42703" || code === "ENOENT")
    return "schema";
  if (code === "ERR_INVALID_URL" || code === "3D000") return "database_url";
  if (code && /CERT|SSL|TLS|SELF_SIGNED|ISSUER|PEM/.test(code))
    return "certificate";
  if (code === "53300") return "connection_limit";
  if (code && /^(EAI_|ENOTFOUND|ECONN|ETIMEDOUT)/.test(code))
    return "database_network";
  return "archive_unavailable";
}

export function exportRange(days: string | null, end = Date.now()) {
  if (!days || !/^[1-7]$/.test(days)) return null;
  return { start: end - Number(days) * 86_400_000, end };
}

// A fixed upper bound and a unique cursor prevent duplicate or skipped rows
// when several sensors arrive in the same millisecond or a run is still open.
export async function* archiveBatches(
  range: NonNullable<ReturnType<typeof exportRange>>,
  signal: AbortSignal,
) {
  const limit = 2500;
  let time = range.start,
    id = "";
  while (!signal.aborted) {
    const page = await db().query<{
      id: string;
      received_ms: string;
      sample: Point;
    }>(
      `SELECT id,received_ms,sample FROM aerosense_samples
       WHERE received_ms >= $1 AND received_ms < $2
         AND (received_ms,id) > ($3::bigint,$4::text)
         AND sample->>'mode' = 'sensors'
         AND sample->'board'->>'device' <> $5
       ORDER BY received_ms,id LIMIT $6`,
      [range.start, range.end, time, id, SERIAL_TEST_DEVICE, limit],
    );
    const last = page.rows.at(-1);
    if (!last || signal.aborted) return;
    yield page.rows.map((row) => row.sample);
    if (page.rows.length < limit) return;
    time = Number(last.received_ms);
    id = last.id;
  }
}
