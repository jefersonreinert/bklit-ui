import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, before, describe, it } from "node:test";
import { artPrompt, factSource, parseResearch, productPrompt } from "../flyers/ai";
import { flyerSvg } from "../flyers/template";

// Never touch the real saved keys
process.env.USERPROFILE = process.env.HOME = mkdtempSync(`${tmpdir()}/flyer-`);
process.env.NEXT_PUBLIC_CONVEX_URL = "https://db.test";
process.env.OPENAI_API_KEY = "sk-test-openai";
process.env.GEMINI_API_KEY = "test-google";
// biome-ignore lint/performance/noDelete: must be unset, not "undefined"
delete process.env.PANEL_JWT_PRIVATE_KEY;

const facts = { name: "Antonin", region: "Malta", vintage: "2024", ean: "5352206072271" };
const settings = {
  textProvider: "openai",
  textModel: "gpt-6.3-astra",
  imageProvider: "openai",
  imageModel: "gpt-image-2.6-sunburst",
  quality: "high",
  textLimit: 30,
  imageLimit: 10,
};
const answer = JSON.stringify({
  identified: true,
  facts: [
    { key: "grape", value: "Merlot", from: "web", url: "https://www.winery.test/antonin" },
    { key: "aging", value: "Oak", from: "web", url: "https://made-up.test/x" },
    { key: "alcohol", value: "14.5% vol.", from: "label", url: "" },
  ],
  concept: { emblem: "crest", scene: "vineyards", dish: "", style: "vintage" },
});

describe("flyer AI helpers", () => {
  it("reads JSON inside a code block and refuses other text", () => {
    assert.equal(parseResearch(`\`\`\`json\n${answer}\n\`\`\``)?.facts.length, 3);
    assert.equal(parseResearch("sorry"), null);
  });
  it("trusts a page only when the search opened that site", () => {
    const seen = ["https://winery.test/home"];
    assert.equal(factSource({ from: "web", url: "https://www.winery.test/a" }, seen).source, "web");
    assert.deepEqual(factSource({ from: "web", url: "https://made-up.test" }, seen), { source: "ai" });
    assert.deepEqual(factSource({ from: "web", url: "javascript:alert(1)" }, seen), { source: "ai" });
  });
  it("asks the page for the exact words and never for the barcode", () => {
    const p = artPrompt("page", facts, {}, { photos: 1, layout: true, transparent: false });
    assert.match(p, /Antonin/);
    assert.ok(!p.includes(facts.ean));
  });
  it("prints the real barcode over the AI's page", () => {
    const look = { crest: "none", art: "none", tone: "cream", draft: false, pageHref: "https://x/p.jpg" };
    const r = flyerSvg(facts, look as never, () => 10);
    assert.equal(r.pictures[0]?.cover, true);
    assert.match(r.svg, /5352206072271|5 ?352206 ?072271/);
  });
});

describe("cocktail drawings", () => {
  it("lets the photo decide the glass over the recipe", () => {
    const drink = { glass: "Hurricane", garnish: "", color: "", ingredients: [], method: "", description: "" };
    const p = { name: "Tikimad", category: "cocktail", drink };
    assert.match(productPrompt(p, true, true), /from the photo, even where the recipe/);
    assert.doesNotMatch(productPrompt(p, true, false), /photo shows/);
  });
});

describe("flyer AI server", () => {
  const real = globalThis.fetch;
  let s: Record<string, unknown> = settings;
  let provider: (url: string, init: RequestInit) => Response;
  let item: object = {};
  const calls: { path: string; args: Record<string, unknown> }[] = [];
  const sent: { url: string; init: RequestInit }[] = [];
  const json = (v: unknown, status = 200) => Response.json(v, { status });
  let run: typeof import("../server/flyer-ai").runFlyerAi;

  before(async () => {
    globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input instanceof Request ? input.url : input);
      if (/^https:\/\/db\.test\/api\/(query|mutation)/.test(url)) {
        const b = JSON.parse(String(init.body)) as { path: string; args: Record<string, unknown>[] };
        const path = b.path.replace(/^(flyers|media)(\.js)?:/, "");
        calls.push({ path, args: b.args[0] ?? {} });
        const value =
          path === "aiContext"
            ? { settings: s, facts, concept: {}, photoUrl: "http://127.0.0.1:3210/api/storage/1", backUrl: null }
            : path === "drawContext"
              ? { settings: s, name: "Woodford Reserve", category: "spirits", photoUrl: "http://127.0.0.1:3210/api/storage/2", ...item }
            : path === "uploadUrl"
              ? "https://db.test/upload"
              : path === "startRun" || path === "startDraw"
                ? "run1"
                : null;
        return json({ status: "success", value, logLines: [] });
      }
      if (url === "https://db.test/upload") {
        return json({ storageId: "file1" });
      }
      if (url.startsWith("https://db.test/api/storage/")) {
        return new Response("jpg", { headers: { "content-type": "image/jpeg" } });
      }
      sent.push({ url, init });
      return provider(url, init);
    }) as typeof fetch;
    ({ runFlyerAi: run } = await import("../server/flyer-ai"));
  });
  after(() => {
    globalThis.fetch = real;
  });
  const go = async (kind: "research" | "page" | "crest" | "drawn", use: object = {}) => {
    s = { ...settings, ...use };
    calls.length = sent.length = 0;
    await run({ session: "x", company: "vino", id: "f1", kind });
  };
  const last = (path: string) => calls.filter((c) => c.path === path).at(-1)?.args;

  it("researches with OpenAI and keeps only real sources", async () => {
    provider = () =>
      json({
        output: [
          { type: "web_search_call", action: { type: "search", sources: [{ url: "https://winery.test/a" }] } },
          { type: "message", content: [{ type: "output_text", text: answer, annotations: [] }] },
        ],
      });
    await go("research");
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.url, "https://api.openai.com/v1/responses");
    const found = last("saveResearch")?.facts as { key: string; source: string }[];
    assert.deepEqual(found.map((f) => f.source), ["web", "ai", "label"]);
    assert.equal(last("endRun")?.refund, false);
  });
  it("researches with Google", async () => {
    provider = () =>
      json({ steps: [{ type: "model_output", content: [{ type: "text", text: answer, annotations: [{ url: "https://winery.test/a" }] }] }] });
    await go("research", { textProvider: "google", textModel: "gemini-4-carbon" });
    assert.equal((last("saveResearch")?.facts as { source: string }[])[0]?.source, "web");
  });
  it("draws the page with OpenAI from the bottle photo", async () => {
    provider = () => json({ data: [{ b64_json: "aGk=" }] });
    await go("page");
    assert.match(sent[0]?.url ?? "", /images\/edits$/);
    const form = sent[0]?.init.body as FormData;
    assert.equal(form.getAll("image[]").length, 1);
    assert.equal(last("setImage")?.slot, "page");
  });
  it("draws a new bottle from the photo, in the bottle's place", async () => {
    provider = () => json({ data: [{ b64_json: "aGk=" }] });
    await go("drawn");
    const form = sent[0]?.init.body as FormData;
    assert.equal(form.getAll("image[]").length, 1);
    assert.match(String(form.get("prompt")), /only as reference/);
    assert.equal(form.get("background"), "transparent");
    assert.equal(last("setImage")?.slot, "bottle");
  });
  it("illustrates a stock item of any bar from its photo", async () => {
    provider = () => json({ data: [{ b64_json: "aGk=" }] });
    const { runBottleAi } = await import("../server/flyer-ai");
    calls.length = sent.length = 0;
    await runBottleAi({ session: "x", company: "ribs-house", target: "item", id: "i1" });
    const form = sent[0]?.init.body as FormData;
    assert.equal(form.getAll("image[]").length, 1);
    assert.match(String(form.get("prompt")), /Woodford Reserve/);
    assert.equal(last("saveDrawn")?.storageId, "file1");
    assert.equal(last("endRun")?.refund, false);
  });
  it("draws fruit and cocktails without a photo, but never a bottle", async () => {
    provider = () => json({ data: [{ b64_json: "aGk=" }] });
    const { runBottleAi } = await import("../server/flyer-ai");
    const one = async (use: object) => {
      item = { photoUrl: null, ...use };
      calls.length = sent.length = 0;
      await runBottleAi({ session: "x", company: "vinomad", target: "item", id: "i1" });
      assert.match(sent[0]?.url ?? "", /images\/generations$/);
      return JSON.parse(String(sent[0]?.init.body)) as { prompt: string; size: string };
    };
    const lemon = await one({ name: "Lemons", category: "produce" });
    assert.equal(lemon.size, "1024x1024");
    assert.match(lemon.prompt, /"Lemons"/);
    const drink = { glass: "Coupe", garnish: "No garnish", color: "#aabbcc", ingredients: ["Gin"], method: "", description: "" };
    const sour = await one({ name: "Gin Sour", category: "Classic Cocktails", drink });
    assert.match(sour.prompt, /Glass: Coupe[\s\S]*No garnish at all/);
    await assert.rejects(one({ name: "Absolut", category: "spirits" }), /foto/);
    assert.equal(sent.length, 0);
    item = {};
  });
  it("draws a transparent crest with Nano Banana", async () => {
    provider = () => json({ steps: [{ type: "model_output", content: [{ type: "image", data: "aGk=", mime_type: "image/png" }] }] });
    await go("crest", { imageProvider: "google", imageModel: "gemini-nano-banana-3" });
    const body = JSON.parse(String(sent[0]?.init.body)) as { response_format: { background?: string } };
    assert.equal(body.response_format.background, "transparent");
    assert.equal(last("setImage")?.slot, "crest");
  });
  it("gives the count back when there was no credit, never the key", async () => {
    provider = () => json({ error: { message: "insufficient_quota" } }, 429);
    await assert.rejects(go("page"), (e: Error) => /OpenAI/.test(e.message) && !e.message.includes("sk-test"));
    assert.equal(sent.length, 1);
    assert.equal(last("endRun")?.refund, true);
  });
});
