import type { NextRequest } from "next/server";
import {
  ResearchError,
  type ResearchEvent,
  researchStock,
} from "@/lib/server/stock-research";
import { hasAccess } from "@/lib/server/whatsapp";

export const dynamic = "force-dynamic";

/**
 * AI research of one asset (symbol overview → IA tab). Streams NDJSON:
 * {type:"step"} per web search / page read, then {type:"report"} or
 * {type:"error"}. Behind the login (each run costs API tokens); answers
 * kept 30 minutes per symbol unless ?refresh=1.
 */

const SYMBOL = /^[A-Za-z0-9^=.-]{1,24}$/;
const TTL_MS = 30 * 60_000;
const cache = new Map<string, Extract<ResearchEvent, { type: "report" }>>();

export async function GET(request: NextRequest) {
  if (!(await hasAccess(request))) {
    return Response.json({ error: "locked" }, { status: 401 });
  }
  const p = request.nextUrl.searchParams;
  const symbol = p.get("symbol") ?? "";
  const name = (p.get("name") ?? symbol).slice(0, 80);
  const price = Number(p.get("price")) || null;
  if (!SYMBOL.test(symbol)) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  const hit = cache.get(symbol);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: ResearchEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
        } catch {
          // client went away
        }
      };
      try {
        if (hit && p.get("refresh") !== "1" && Date.now() - hit.at < TTL_MS) {
          send(hit);
        } else {
          await researchStock(
            { symbol, name, price },
            (e) => {
              if (e.type === "report") {
                cache.set(symbol, e);
              }
              send(e);
            },
            request.signal
          );
        }
      } catch (err) {
        send({
          type: "error",
          message:
            err instanceof ResearchError
              ? err.message
              : "A pesquisa falhou. Tente de novo em instantes.",
        });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
