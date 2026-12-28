import { z } from "zod";
import { bearer, validReader } from "@/lib/server/access";
import { cache } from "@/lib/server/db";
import { modes, phases } from "@/lib/types";

const number = z.number().min(-300).max(600).nullable();
const input = z.strictObject({
  phase: z.enum(phases),
  mode: z.enum(modes),
  rear: number,
  margin: number,
  rate: number,
  eta: number,
  upper: number,
  disagreement: z.boolean(),
});
const output = z.strictObject({
  summary: z.string().min(1).max(430),
  check: z.string().min(1).max(230),
  note: z.string().min(1).max(250),
});
function reject(status: number) {
  return Response.json({ error: "Use the local analysis." }, { status });
}
export async function POST(req: Request) {
  if (!validReader(bearer(req))) return reject(401);
  const key = process.env.GEMINI_API_KEY,
    model = process.env.GEMINI_MODEL;
  if (!key || !model || !/^gemini-[a-z0-9.-]+$/.test(model)) return reject(503);
  if (
    !req.headers.get("content-type")?.includes("application/json") ||
    Number(req.headers.get("content-length") ?? 0) > 2048
  )
    return reject(400);
  const data = input.safeParse(await req.json().catch(() => null));
  if (!data.success) return reject(400);
  try {
    const windowKey = "aerosense:explain:" + Math.floor(Date.now() / 60000);
    const count = await cache()
      .multi()
      .incr(windowKey)
      .expire(windowKey, 120)
      .exec();
    if (!count || count[0][0] || Number(count[0][1]) > 3) return reject(429);
    const prompt =
      "Describe this simulated passenger cabin and give one check of the simulated inputs and a short lab log note. Temperatures in Celsius, rate per minute, ETA in seconds, null means unknown. No operational instructions, airworthiness, component failure or dispatch claims. Each field under 180 characters. " +
      JSON.stringify(data.data);
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
        model +
        ":generateContent",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(9500),
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.15,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                summary: { type: "STRING" },
                check: { type: "STRING" },
                note: { type: "STRING" },
              },
              required: ["summary", "check", "note"],
            },
          },
        }),
      },
    );
    if (!res.ok) return reject(503);
    const body = await res.json();
    return Response.json(
      output.parse(JSON.parse(body.candidates[0].content.parts[0].text)),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return reject(503);
  }
}
