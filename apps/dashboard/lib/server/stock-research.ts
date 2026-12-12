import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
// biome-ignore lint/performance/noNamespaceImport: zod is used as a namespace (z.object…)
import * as z from "zod/v4";
import { providerKey } from "./ai/service";

/**
 * "IA" tab of the symbol overview: Claude researches one asset on the web
 * right now (Anthropic's web search and fetch tools) and hands back a
 * structured report — summary, sentiment, dated news with sources, insights,
 * catalysts, risks / opportunities, key numbers and analyst views — through
 * a strict `report` tool. Progress (each search / page read) is streamed.
 */

const MODEL = "claude-opus-5-5";
const WWW = /^www\./;

export class ResearchError extends Error {
  readonly status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.status = status;
  }
}

const Impact = z.enum(["positive", "negative", "neutral"]);

export const ReportSchema = z.object({
  summary: z
    .string()
    .describe("3-5 sentences: what is happening with this asset now"),
  sentiment: z.enum(["bullish", "neutral", "bearish"]),
  sentimentScore: z
    .number()
    .describe("-100 (very negative) … 100 (very positive), from the news"),
  news: z
    .array(
      z.object({
        title: z.string(),
        source: z.string().describe("Publisher, e.g. Reuters"),
        url: z.string(),
        date: z.string().describe("YYYY-MM-DD"),
        summary: z.string().describe("1-2 sentences"),
        impact: Impact,
      })
    )
    .describe("Up to 10 most relevant recent news items, newest first"),
  insights: z
    .array(z.object({ title: z.string(), detail: z.string() }))
    .describe("3-6 non-obvious takeaways an investor should know"),
  catalysts: z
    .array(z.object({ date: z.string(), event: z.string() }))
    .describe("Upcoming dated events (earnings, launches, rulings, macro)"),
  risks: z.array(z.string()).describe("2-5 short risks"),
  opportunities: z.array(z.string()).describe("2-5 short opportunities"),
  metrics: z
    .array(z.object({ label: z.string(), value: z.string(), note: z.string() }))
    .describe("Key recent numbers found (results, guidance, flows…)"),
  analystViews: z
    .array(
      z.object({
        firm: z.string(),
        rating: z.string(),
        target: z.number().nullable().describe("Price target, or null"),
        date: z.string(),
      })
    )
    .describe("Recent rating changes / targets found, if any"),
});

export type StockReport = z.infer<typeof ReportSchema>;

export type ResearchEvent =
  | { type: "step"; text: string }
  | { type: "report"; report: StockReport; searches: number; at: number }
  | { type: "error"; message: string };

const SYSTEM = `You are a markets research assistant inside a trading dashboard. Research the asset you are given on the web right now and report what matters to an investor today.

How to work:
- Use web_search several times: latest news (last 2-4 weeks), results and guidance, analyst rating changes and price targets, upcoming events, sector / macro context. Prefer primary and reputable sources (company IR, regulators, Reuters, Bloomberg, CNBC, FT, WSJ, Valor, InfoMoney, Yahoo Finance). Use web_fetch to read a page when a snippet is not enough.
- Only report facts you saw on a page, with its real URL and date. Never invent news, numbers or targets; leave a list empty when you found nothing.
- Indices, currencies, commodities and crypto have no company results: cover drivers, flows, central banks and macro instead.

When done, call report exactly once with everything, written in Brazilian Portuguese (titles of news may stay in their language), then finish with one short sentence.`;

/** Research `symbol` on the web; calls `emit` with progress and the report. */
export async function researchStock(
  input: { symbol: string; name: string; price?: number | null },
  emit: (e: ResearchEvent) => void,
  signal?: AbortSignal
) {
  const saved = await providerKey("anthropic").catch(() => null);
  const apiKey = saved?.key ?? process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new ResearchError(
      "Configure a chave da Anthropic em Configurações → AI Providers.",
      503
    );
  }

  let found: StockReport | null = null;
  const report = betaZodTool({
    name: "report",
    description:
      "Deliver the finished research on the asset. Call exactly once, at the end.",
    inputSchema: ReportSchema,
    run: (r) => {
      found = r;
      return "Saved.";
    },
  });

  const client = new Anthropic({ apiKey, maxRetries: 2 });
  const today = new Date().toISOString().slice(0, 10);
  const runner = client.beta.messages.toolRunner(
    {
      model: MODEL,
      max_tokens: 16_000,
      max_iterations: 20,
      output_config: { effort: "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [
        { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
      ],
      tools: [
        report,
        { type: "web_search_20260318", name: "web_search", max_uses: 8 },
        { type: "web_fetch_20260318", name: "web_fetch", max_uses: 4 },
      ],
      messages: [
        {
          role: "user",
          content: `Today is ${today}. Research this asset: ${input.name} (ticker ${input.symbol})${
            input.price ? `, last price ${input.price}` : ""
          }.`,
        },
      ],
    },
    { signal }
  );

  let searches = 0;
  for await (const message of runner) {
    searches += message.usage.server_tool_use?.web_search_requests ?? 0;
    for (const block of message.content) {
      if (block.type !== "server_tool_use") {
        continue;
      }
      const args = block.input as { query?: string; url?: string };
      if (block.name === "web_search" && args.query) {
        emit({ type: "step", text: `Pesquisando: ${args.query}` });
      } else if (block.name === "web_fetch" && args.url) {
        const host = (() => {
          try {
            return new URL(args.url).hostname.replace(WWW, "");
          } catch {
            return args.url;
          }
        })();
        emit({ type: "step", text: `Lendo: ${host}` });
      }
    }
  }
  if (!found) {
    throw new ResearchError("O Claude não conseguiu montar o relatório.", 502);
  }
  emit({ type: "report", report: found, searches, at: Date.now() });
}
