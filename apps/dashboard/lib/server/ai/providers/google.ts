import {
  AiError,
  type AiProviderAdapter,
  classifyHttp,
  classifyThrown,
} from "../types";

/** Google Gemini (also draws: Nano Banana) over its Interactions API. */

const BASE = "https://generativelanguage.googleapis.com/v1beta";

async function call(key: string, path: string, signal: AbortSignal, body?: unknown) {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        "x-goog-api-key": key,
        "api-revision": "2026-05-20",
        "content-type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal,
    });
  } catch (err) {
    throw classifyThrown(err, signal);
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; status?: string };
  };
  if (!res.ok) {
    const message = data.error?.message ?? `Google: HTTP ${res.status}`;
    throw new AiError(classifyHttp(res.status, message, data.error?.status), message, {
      status: res.status,
    });
  }
  return data as unknown;
}

export const googleAdapter: AiProviderAdapter = {
  id: "google",
  async listModels(key, signal) {
    const r = (await call(key, "/models?pageSize=200", signal)) as {
      models?: { name: string; displayName?: string }[];
    };
    return (r.models ?? [])
      .map((m) => ({ id: m.name.replace(/^models\//, ""), name: m.displayName }))
      .filter((m) => m.id.startsWith("gemini") && !/image|banana|tts|embedding|live|audio/.test(m.id));
  },
  async vision(key, model, req, signal) {
    const r = (await call(key, "/interactions", signal, {
      model,
      system_instruction: req.system,
      input: [
        { type: "text", text: req.prompt },
        { type: "image", mime_type: req.mediaType, data: req.image },
      ],
      generation_config: { max_output_tokens: req.maxTokens },
      store: false,
    })) as { steps?: { type?: string; content?: { text?: string }[] }[] };
    return {
      text: (r.steps ?? [])
        .filter((s) => s.type === "model_output")
        .flatMap((s) => s.content ?? [])
        .map((c) => c.text ?? "")
        .join("")
        .trim(),
      model,
    };
  },
};
