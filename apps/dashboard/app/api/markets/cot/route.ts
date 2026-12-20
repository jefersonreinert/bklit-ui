import type { NextRequest } from "next/server";
import { cotInstrument } from "@/lib/cot/instruments";
import { cotBoard, cotSeries } from "@/lib/server/cot";

export const dynamic = "force-dynamic";

/**
 * Commitments of Traders (public data, no login):
 *   (no key)          every market, legacy report, last 3 years
 *   ?key=EUR&years=5  one market: legacy + its detailed report (TFF or
 *                     Disaggregated)
 * From the platform copy (Convex) or straight from the CFTC.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const key = p.get("key");
  const years = Math.min(Math.max(Number(p.get("years")) || 3, 1), 20);
  try {
    if (key) {
      const inst = cotInstrument(key);
      if (!inst) {
        return Response.json({ error: "mercado desconhecido" }, { status: 400 });
      }
      return Response.json(await cotSeries(inst, years), {
        headers: { "cache-control": "public, max-age=900" },
      });
    }
    return Response.json(await cotBoard(), {
      headers: { "cache-control": "public, max-age=900" },
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "CFTC indisponível" },
      { status: 502 }
    );
  }
}
