import { ipAddress } from "@vercel/functions";
import { inspect } from "@/lib/analysis";
import { csvHeader, csvRow } from "@/lib/csv";
import {
  archiveBatches,
  archiveIssue,
  ensureArchive,
  exportRange,
} from "@/lib/server/archive";
import { cache, db } from "@/lib/server/db";
import { flush, pending } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
const headers = { "Cache-Control": "private, no-store" };
const failure = (error: string, status = 503) =>
  Response.json({ error }, { status, headers });

// Retry an existing backlog even when the board is stopped. Reuse an in-flight
// check per instance so multiple viewers don't each open an Aiven connection.
let checking: Promise<{ pending: number | null; issue?: string }> | undefined;
async function health() {
  await ensureArchive();
  const { rows } = await db().query(
    "SELECT has_table_privilege(current_user, 'aerosense_samples', 'INSERT') AS writable",
  );
  if (!rows[0]?.writable)
    return { pending: null, issue: "database_permissions" };
  if (!process.env.REDIS_URL) return { pending: null };
  let count: number | null = null;
  try {
    count = await pending();
    if (count) {
      await flush();
      count = await pending();
    }
    return { pending: count };
  } catch (e) {
    return { pending: count, issue: archiveIssue(e) };
  }
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const days = params.get("days");
  const range = exportRange(days);
  if (params.size && (!range || params.size !== 1))
    return failure("invalid_range", 400);
  if (!process.env.DATABASE_URL) return failure("database_url");
  try {
    if (!range) {
      checking ??= health().finally(() => {
        checking = undefined;
      });
      return Response.json(await checking, { headers });
    }
    // Only the time-bounded sensor CSV is public. Full run history, replays
    // and private APIs retain their original authentication.
    if (process.env.REDIS_URL) {
      const bucket =
        "aero:export:" +
        (ipAddress(req) ?? "shared") +
        ":" +
        Math.floor(Date.now() / 60000);
      const n = await cache()
        .eval(
          `
        local n=redis.call('INCR',KEYS[1])
        if n==1 then redis.call('EXPIRE',KEYS[1],120) end
        return n`,
          1,
          bucket,
        )
        .catch(() => null);
      if (Number(n) > 10) return failure("retry_later", 429);
    }
    await ensureArchive();
    const batches = archiveBatches(range, req.signal);
    let batch = await batches.next();
    if (batch.done) return new Response(null, { status: 204, headers });
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(csvHeader));
      },
      async pull(controller) {
        if (batch.done) return controller.close();
        const csv = batch.value
          .map((point) => csvRow({ point, d: inspect(point) }, "Wokwi sensors"))
          .join("");
        controller.enqueue(encoder.encode(csv));
        batch = await batches.next();
      },
      async cancel() {
        await batches.return(undefined);
      },
    });
    return new Response(stream, {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="AeroSense-sensors-' + days + 'd.csv"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    const issue = archiveIssue(e);
    console.warn("[AeroSense] Archive unavailable.", issue);
    return failure(issue);
  }
}
