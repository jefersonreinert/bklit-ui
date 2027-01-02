import type { NextRequest } from "next/server";
import { z } from "zod";
import { ART_KINDS } from "@/lib/flyers/ai";
import { aiAccess } from "@/lib/server/ai/access";
import { FlyerAiError, runBottleAi, runFlyerAi } from "@/lib/server/flyer-ai";
import { POS_SESSION_HEADER } from "@/lib/server/pos-session";

/**
 * The flyer AI: POST { company, id, kind }, or { company, id, target } to
 * illustrate a product, stock item or cocktail sheet. Drawing takes minutes, so the
 * answer is sent as spaces until the JSON at the end: nothing between the
 * phone and here gives up on a silent connection.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const Bottle = z.object({
  company: z.string().min(1).max(40),
  id: z.string().min(1).max(80),
  target: z.enum(["product", "item", "recipe"]),
});

const Body = z.object({
  company: z.string().min(1).max(40),
  id: z.string().min(1).max(60),
  kind: z.enum(["research", ...ART_KINDS]),
  note: z.string().max(500).optional(),
  layout: z
    .string()
    .max(4_000_000)
    .regex(/^data:image\/jpeg;base64,/)
    .optional(),
});

export async function POST(request: NextRequest) {
  const session = request.headers.get(POS_SESSION_HEADER) ?? "";
  if (!(session && (await aiAccess(request, "use")))) {
    return Response.json({ error: "Entre no POS com permissão de produtos ou estoque." }, { status: 401 });
  }
  const raw = await request.json().catch(() => null);
  const bottle = Bottle.safeParse(raw);
  const body = Body.safeParse(raw);
  let job: () => Promise<void>;
  if (bottle.success) {
    job = () => runBottleAi({ ...bottle.data, session });
  } else if (body.success) {
    const { layout, ...input } = body.data;
    job = () =>
      runFlyerAi({
        ...input,
        session,
        layout: layout
          ? { type: "image/jpeg", data: layout.slice(layout.indexOf(",") + 1) }
          : undefined,
      });
  } else {
    return Response.json({ error: "Pedido inválido." }, { status: 400 });
  }
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(c) {
      // The person may leave the page: the work still ends and is saved
      const send = (s: string) => {
        try {
          c.enqueue(enc.encode(s));
        } catch {
          // connection closed
        }
      };
      send(" ");
      const beat = setInterval(() => send(" "), 8000);
      let out: { ok?: true; error?: string } = { ok: true };
      try {
        await job();
      } catch (err) {
        out = { error: err instanceof FlyerAiError ? err.message : "A IA falhou. Tente de novo." };
      }
      clearInterval(beat);
      send(JSON.stringify(out));
      try {
        c.close();
      } catch {
        // connection closed
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
