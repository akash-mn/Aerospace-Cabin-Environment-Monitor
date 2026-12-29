import { enabled, validReader, bearer } from "@/lib/server/access";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  const operator = validReader(bearer(request));
  return Response.json(
    {
      enabled: enabled(),
      history: operator && !!process.env.DATABASE_URL,
      archive: !!process.env.DATABASE_URL,
      copilot:
        operator && !!process.env.GEMINI_API_KEY && !!process.env.GEMINI_MODEL,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
