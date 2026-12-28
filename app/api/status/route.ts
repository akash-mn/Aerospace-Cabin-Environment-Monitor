import { enabled, validReader } from "@/lib/server/access";
export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(
    {
      enabled: enabled(),
      reader: validReader(process.env.AERO_READ_TOKEN),
      archive: !!process.env.DATABASE_URL,
      copilot: !!process.env.GEMINI_API_KEY && !!process.env.GEMINI_MODEL,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
