import { bearer, canRead } from "@/lib/server/access";
import { sessions, readRun } from "@/lib/server/storage";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!canRead(bearer(request)))
    return Response.json({ error: "Reader token required" }, { status: 401 });
  if (!process.env.DATABASE_URL)
    return Response.json({ error: "Archive not configured" }, { status: 503 });
  const query = new URL(request.url).searchParams;
  const session = query.get("session"),
    from = Number(query.get("offset") ?? 0);
  if (
    (session && !/^[a-zA-Z0-9_:-]{1,100}$/.test(session)) ||
    !Number.isSafeInteger(from) ||
    from < 0 ||
    from > 5000000
  )
    return Response.json({ error: "Invalid query" }, { status: 400 });
  try {
    return Response.json(
      session ? await readRun(session, from) : await sessions(),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return Response.json(
      { error: "Archive unavailable. Check PostgreSQL and the migration." },
      { status: 503 },
    );
  }
}
