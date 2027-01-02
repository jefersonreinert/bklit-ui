import { ConvexHttpClient } from "convex/browser";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { AI_ERROR_LABELS } from "@/lib/ai/providers-meta";
import {
  type ArtKind,
  artPrompt,
  drawSubject,
  factSource,
  type FlyerProvider,
  parseResearch,
  productPrompt,
  RESEARCH_SCHEMA,
  RESEARCH_SYSTEM,
  researchPrompt,
  slotOf,
} from "@/lib/flyers/ai";
import { storageUrl } from "@/lib/pos/storage-url";
import { keyOrEnv } from "./ai/service";
import { AiError, classifyHttp, classifyThrown } from "./ai/types";
import { convexUrl } from "./panel-jwt";

/**
 * The AI behind the flyers: reads the bottle photo and searches the web,
 * and draws (OpenAI, or Google's Nano Banana). Each paid request is counted
 * in the database before it is made and is never repeated by itself.
 */

export class FlyerAiError extends Error {}

interface Picture {
  data: string;
  type: string;
}

const NAMES: Record<FlyerProvider, string> = {
  openai: "ChatGPT (OpenAI)",
  google: "Nano Banana (Google)",
};
const TEXT_MS = 240_000;
const IMAGE_MS = 280_000;

async function post(
  url: string,
  headers: Record<string, string>,
  body: string | FormData,
  ms: number
) {
  const signal = AbortSignal.timeout(ms);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        ...headers,
        ...(typeof body === "string" ? { "content-type": "application/json" } : {}),
      },
      body,
      cache: "no-store",
      signal,
    });
    if (res.ok) {
      return (await res.json()) as Record<string, unknown>;
    }
  } catch (err) {
    throw classifyThrown(err, signal);
  }
  const raw = await res.text().catch(() => "");
  let message = raw.slice(0, 300);
  let code: string | undefined;
  try {
    const e = (JSON.parse(raw) as { error?: { message?: string; code?: unknown } }).error;
    message = e?.message ?? message;
    code = e?.code === undefined ? undefined : String(e.code);
  } catch {
    // not JSON
  }
  throw new AiError(classifyHttp(res.status, message, code), message, { status: res.status });
}

const openaiHeaders = (key: string) => ({ authorization: `Bearer ${key}` });
const googleHeaders = (key: string) => ({
  "x-goog-api-key": key,
  "api-revision": "2026-05-20",
});
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta/interactions";

interface Part {
  type?: string;
  text?: string;
  refusal?: string;
  data?: string;
  mime_type?: string;
  annotations?: { url?: string }[];
}
interface Step {
  type?: string;
  content?: Part[];
  result?: string;
  action?: { url?: string; sources?: { url?: string }[] };
}

/** Text answer with web search, and every page the search opened. */
async function ask(
  provider: FlyerProvider,
  key: string,
  model: string,
  prompt: string,
  photos: Picture[]
) {
  let steps: Step[];
  if (provider === "openai") {
    const r = await post(
      "https://api.openai.com/v1/responses",
      openaiHeaders(key),
      JSON.stringify({
        model,
        instructions: RESEARCH_SYSTEM,
        input: [
          {
            role: "user",
            content: [
              ...photos.map((p) => ({
                type: "input_image",
                detail: "high",
                image_url: `data:${p.type};base64,${p.data}`,
              })),
              { type: "input_text", text: prompt },
            ],
          },
        ],
        tools: [{ type: "web_search" }],
        include: ["web_search_call.action.sources"],
        reasoning: { effort: "medium" },
        text: {
          format: { type: "json_schema", name: "wine_sheet", strict: true, schema: RESEARCH_SCHEMA },
        },
        max_output_tokens: 16_000,
        store: false,
      }),
      TEXT_MS
    );
    steps = (r.output ?? []) as Step[];
  } else {
    const r = await post(
      GOOGLE,
      googleHeaders(key),
      JSON.stringify({
        model,
        system_instruction: RESEARCH_SYSTEM,
        input: [
          { type: "text", text: prompt },
          ...photos.map((p) => ({ type: "image", mime_type: p.type, data: p.data })),
        ],
        tools: [{ type: "google_search" }],
        response_format: { type: "text", mime_type: "application/json", schema: RESEARCH_SCHEMA },
        store: false,
      }),
      TEXT_MS
    );
    steps = (r.steps ?? []) as Step[];
  }
  const parts = steps
    .filter((s) => s.type === "message" || s.type === "model_output")
    .flatMap((s) => s.content ?? []);
  const refusal = parts.find((p) => p.refusal)?.refusal;
  if (refusal) {
    throw new AiError("refused", refusal);
  }
  const consulted = [
    ...steps.flatMap((s) => [s.action?.url, ...(s.action?.sources ?? []).map((x) => x.url)]),
    ...parts.flatMap((p) => (p.annotations ?? []).map((a) => a.url)),
  ].filter((u): u is string => Boolean(u));
  return { text: parts.map((p) => p.text ?? "").join(""), consulted };
}

const SIZE: Record<ArtKind, { openai: string; google: string }> = {
  page: { openai: "1536x2176", google: "3:4" },
  crest: { openai: "1024x1024", google: "1:1" },
  art: { openai: "1536x1024", google: "3:2" },
  drawn: { openai: "1024x1536", google: "2:3" },
  bottle: { openai: "1024x1536", google: "2:3" },
};

/** Models that can leave the background transparent. */
const transparentOk = (provider: FlyerProvider, model: string) =>
  provider === "openai" || model === "gemini-nano-banana-3";

async function draw(
  provider: FlyerProvider,
  key: string,
  model: string,
  quality: string,
  kind: ArtKind,
  prompt: string,
  refs: Picture[]
): Promise<Picture> {
  const clear = kind !== "page" && transparentOk(provider, model);
  if (provider === "openai") {
    const form = new FormData();
    form.set("model", model);
    form.set("prompt", prompt);
    form.set("size", SIZE[kind].openai);
    form.set("quality", quality);
    form.set("output_format", clear ? "webp" : "jpeg");
    if (clear) {
      form.set("background", "transparent");
      form.set("output_compression", "90");
    }
    refs.forEach((p, i) =>
      form.append(
        "image[]",
        new Blob([Buffer.from(p.data, "base64")], { type: p.type }),
        `${i + 1}.${p.type.split("/")[1]}`
      )
    );
    const r = await post(
      `https://api.openai.com/v1/images/${refs.length ? "edits" : "generations"}`,
      openaiHeaders(key),
      refs.length
        ? form
        : JSON.stringify(Object.fromEntries(form.entries())),
      IMAGE_MS
    );
    const data = (r.data as { b64_json?: string }[] | undefined)?.[0]?.b64_json;
    if (data) {
      return { data, type: clear ? "image/webp" : "image/jpeg" };
    }
  } else {
    const r = await post(
      GOOGLE,
      googleHeaders(key),
      JSON.stringify({
        model,
        input: [
          { type: "text", text: prompt },
          ...refs.map((p) => ({ type: "image", mime_type: p.type, data: p.data })),
        ],
        response_format: {
          type: "image",
          aspect_ratio: SIZE[kind].google,
          image_size: kind === "page" ? "2K" : "1K",
          mime_type: clear ? "image/png" : "image/jpeg",
          ...(clear ? { background: "transparent" } : {}),
        },
        store: false,
      }),
      IMAGE_MS
    );
    const image = ((r.steps ?? []) as Step[])
      .filter((s) => s.type === "model_output")
      .flatMap((s) => s.content ?? [])
      .find((p) => p.type === "image" && p.data);
    if (image?.data) {
      return { data: image.data, type: image.mime_type ?? (clear ? "image/png" : "image/jpeg") };
    }
  }
  throw new AiError("refused", "A IA respondeu sem imagem.");
}

async function load(url: string | null): Promise<Picture | null> {
  if (!url) {
    return null;
  }
  const res = await fetch(storageUrl(url, convexUrl() ?? ""), {
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new FlyerAiError("Não deu para abrir a foto da garrafa. Envie de novo.");
  }
  return {
    data: Buffer.from(await res.arrayBuffer()).toString("base64"),
    type: res.headers.get("content-type")?.split(";")[0] || "image/jpeg",
  };
}

export interface FlyerAiInput {
  session: string;
  company: string;
  id: string;
  kind: "research" | ArtKind;
  note?: string;
  /** Our own drawing of the sheet, as the layout to follow. */
  layout?: Picture;
}

/** Words for the person: what happened, and what the provider said. */
function explain(err: unknown, provider: FlyerProvider) {
  if (err instanceof FlyerAiError) {
    return err;
  }
  if (err instanceof ConvexError) {
    return new FlyerAiError(String(err.data));
  }
  if (err instanceof AiError) {
    return new FlyerAiError(
      `${NAMES[provider]}: ${AI_ERROR_LABELS[err.kind]}. ${err.message.slice(0, 200)}`
    );
  }
  console.error("[flyer-ai]", err);
  return new FlyerAiError("A IA falhou. Tente de novo.");
}

async function keyFor(provider: FlyerProvider) {
  const saved = await keyOrEnv(provider);
  if (!saved) {
    throw new FlyerAiError(
      `Falta a chave do ${NAMES[provider]}. Um administrador coloca em Gestão → IA e chaves.`
    );
  }
  return saved;
}

/** Stores a drawing in the database's files. */
async function keep(to: string, image: Picture) {
  const up = await fetch(storageUrl(to, convexUrl() ?? ""), {
    method: "POST",
    headers: { "Content-Type": image.type },
    body: Buffer.from(image.data, "base64"),
  });
  if (!up.ok) {
    throw new AiError("timeout", "Não deu para guardar o desenho.");
  }
  return ((await up.json()) as { storageId: Id<"_storage"> }).storageId;
}

/** Surely not charged: the day's count is given back. */
const notCharged = (err: unknown) =>
  err instanceof AiError && !err.maybeBilled && err.kind !== "refused";

/** Draws a product or stock item of any bar from its photo. */
export async function runBottleAi(input: {
  session: string;
  company: string;
  target: "product" | "item" | "recipe";
  id: string;
}) {
  const url = convexUrl();
  if (!url) {
    throw new FlyerAiError("Banco de dados não configurado.");
  }
  const db = new ConvexHttpClient(url);
  const at = { session: input.session, company: input.company };
  let provider: FlyerProvider = "openai";
  let runId: Id<"flyerRuns"> | undefined;
  try {
    const ctx = await db.query(api.media.drawContext, input);
    provider = ctx.settings.imageProvider;
    const model = ctx.settings.imageModel;
    const saved = await keyFor(provider);
    const photo = await load(ctx.photoUrl);
    const subject = drawSubject(ctx.category);
    if (!photo && subject === "product") {
      throw new FlyerAiError("Tire ou envie primeiro a foto.");
    }
    runId = await db.mutation(api.media.startDraw, { ...input, provider, model });
    const image = await draw(
      provider,
      saved.key,
      model,
      ctx.settings.quality,
      // Fruit and vegetables are wide: a square like the crest's
      subject === "produce" ? "crest" : "drawn",
      productPrompt(ctx, transparentOk(provider, model), Boolean(photo)),
      photo ? [photo] : []
    );
    const storageId = await keep(await db.mutation(api.media.uploadUrl, at), image);
    await db.mutation(api.media.saveDrawn, { ...input, storageId });
    await db.mutation(api.flyers.endRun, { ...at, runId, refund: false });
  } catch (err) {
    if (runId) {
      await db
        .mutation(api.flyers.endRun, { ...at, runId, refund: notCharged(err) })
        .catch(() => null);
    }
    throw explain(err, provider);
  }
}

export async function runFlyerAi(input: FlyerAiInput) {
  const url = convexUrl();
  if (!url) {
    throw new FlyerAiError("Banco de dados não configurado.");
  }
  const db = new ConvexHttpClient(url);
  const at = { session: input.session, company: input.company };
  const id = input.id as Id<"flyers">;
  const research = input.kind === "research";
  let provider: FlyerProvider = "openai";
  let runId: Id<"flyerRuns"> | undefined;
  try {
    const ctx = await db.query(api.flyers.aiContext, { ...at, id });
    const s = ctx.settings;
    provider = research ? s.textProvider : s.imageProvider;
    const model = research ? s.textModel : s.imageModel;
    const saved = await keyFor(provider);
    const photos = (await Promise.all([load(ctx.photoUrl), load(ctx.backUrl)])).filter(
      (p): p is Picture => p !== null
    );
    if (!photos.length && input.kind !== "art") {
      throw new FlyerAiError("Tire ou envie primeiro a foto da garrafa.");
    }
    // Counted before spending; the same flyer never runs twice at once
    runId = await db.mutation(api.flyers.startRun, { ...at, id, kind: input.kind, provider, model });

    if (input.kind === "research") {
      const { text, consulted } = await ask(
        provider,
        saved.key,
        model,
        researchPrompt(ctx.facts, photos.length > 1),
        photos
      );
      const found = parseResearch(text);
      if (!found) {
        throw new AiError("timeout", "A IA respondeu num formato inesperado.");
      }
      if (!found.identified && !found.facts.length) {
        await db.mutation(api.flyers.endRun, { ...at, runId, refund: false });
        throw new FlyerAiError(
          "A IA não reconheceu o vinho. Tire outra foto, de frente e com o rótulo nítido."
        );
      }
      await db.mutation(api.flyers.saveResearch, {
        ...at,
        id,
        concept: found.concept as Record<string, string>,
        facts: found.facts.map((f) => ({
          key: f.key,
          value: f.value,
          ...factSource(f, consulted),
        })),
      });
    } else {
      const kind = input.kind;
      const refs = [
        ...(kind === "page" ? photos : kind === "art" ? [] : photos.slice(0, 1)),
        ...(kind === "page" && input.layout ? [input.layout] : []),
      ];
      const image = await draw(
        provider,
        saved.key,
        model,
        s.quality,
        kind,
        artPrompt(kind, ctx.facts, ctx.concept, {
          note: input.note,
          photos: photos.length,
          layout: Boolean(input.layout),
          transparent: transparentOk(provider, model),
        }),
        refs
      );
      const storageId = await keep(
        await db.mutation(api.flyers.uploadUrl, at),
        image
      );
      await db.mutation(api.flyers.setImage, { ...at, id, slot: slotOf(kind), storageId, ai: true });
    }
    await db.mutation(api.flyers.endRun, { ...at, runId, refund: false });
  } catch (err) {
    if (runId) {
      await db
        .mutation(api.flyers.endRun, { ...at, runId, refund: notCharged(err) })
        .catch(() => null);
    }
    throw explain(err, provider);
  }
}
