import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { calendar, dayRange, news, quotes, sparks } from "./data.ts";
import { NOTES_TOOLS } from "./notes-tools.ts";

/**
 * The assistant's tools: read-only market data, run in this process.
 * Results are compact JSON so the model can build its own tables.
 */

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const fail = (err: unknown) => ({
  content: [{ type: "text" as const, text: `Erro: ${err instanceof Error ? err.message : String(err)}` }],
  isError: true,
});
const READ_ONLY = { annotations: { readOnlyHint: true, openWorldHint: true } };

const cotacoes = tool(
  "cotacoes",
  "Cotações atuais (atrasadas, Yahoo) com variação do dia. Use símbolos do Yahoo Finance: índices ^GSPC (S&P 500), ^IXIC (Nasdaq), ^DJI, ^BVSP (Ibovespa), ^GDAXI, ^FTSE, ^N225; forex EURUSD=X, GBPUSD=X, USDJPY=X, BRL=X (USD/BRL), EURBRL=X; ouro GC=F, petróleo CL=F, prata SI=F; cripto BTC-USD, ETH-USD; ações AAPL, MSFT, NVDA, PETR4.SA, VALE3.SA etc.",
  { simbolos: z.array(z.string()).min(1).max(30).describe("Símbolos do Yahoo Finance") },
  async ({ simbolos }) => {
    try {
      const qs = await quotes(simbolos);
      return ok(
        qs.map((q) => ({
          simbolo: q.symbol,
          nome: q.name,
          preco: q.price,
          fechamento_anterior: q.prevClose,
          variacao: q.change,
          variacao_pct: q.changePct === undefined ? undefined : Number(q.changePct.toFixed(3)),
          moeda: q.currency,
          mercado: q.marketState,
        })),
      );
    } catch (e) {
      return fail(e);
    }
  },
  READ_ONLY,
);

const intraday = tool(
  "grafico_do_dia",
  "Preços do dia (intraday, ~15 min) para ver a tendência: abertura, máxima, mínima, último e a série resumida.",
  { simbolos: z.array(z.string()).min(1).max(10).describe("Símbolos do Yahoo Finance") },
  async ({ simbolos }) => {
    try {
      const ss = await sparks(simbolos);
      return ok(
        ss.map((s) => ({
          simbolo: s.symbol,
          fechamento_anterior: s.prevClose,
          abertura: s.closes[0],
          maxima: s.closes.length ? Math.max(...s.closes) : undefined,
          minima: s.closes.length ? Math.min(...s.closes) : undefined,
          ultimo: s.closes.at(-1),
          serie: s.closes.filter((_, i, a) => i % Math.max(1, Math.ceil(a.length / 24)) === 0),
        })),
      );
    } catch (e) {
      return fail(e);
    }
  },
  READ_ONLY,
);

const calendario = tool(
  "calendario_economico",
  "Eventos do calendário econômico (horário em UTC no campo time), com impacto, moeda e números atual/previsão/anterior.",
  {
    periodo: z.enum(["hoje", "amanha", "semana"]).default("hoje"),
    impacto_minimo: z.enum(["low", "medium", "high"]).default("medium"),
    moeda: z.string().optional().describe("Filtra por moeda, ex.: USD, EUR, BRL"),
  },
  async ({ periodo, impacto_minimo, moeda }) => {
    try {
      const { from, to } = dayRange(periodo);
      const rank: Record<string, number> = { low: 0, medium: 1, high: 2 };
      const events = (await calendar(from, to))
        .filter((e) => (rank[e.impact] ?? 0) >= (rank[impacto_minimo] ?? 0))
        .filter((e) => !moeda || e.currency.toUpperCase() === moeda.toUpperCase())
        .slice(0, 60)
        .map((e) => ({
          time: e.time,
          moeda: e.currency,
          impacto: e.impact,
          evento: e.title,
          atual: e.actual,
          previsao: e.forecast,
          anterior: e.previous,
        }));
      return ok({ agora_utc: new Date().toISOString(), eventos: events });
    } catch (e) {
      return fail(e);
    }
  },
  READ_ONLY,
);

const noticias = tool(
  "noticias",
  "Manchetes recentes de mercados e economia (MarketWatch, Bloomberg, Investing.com), com link.",
  {
    fonte: z.string().optional().describe("bloomberg, marketwatch ou investing"),
    busca: z.string().optional().describe("Palavra para filtrar os títulos, ex.: Fed, ouro, Nvidia"),
    limite: z.number().int().min(1).max(30).default(12),
  },
  async ({ fonte, busca, limite }) => {
    try {
      const q = busca?.toLowerCase();
      const items = (await news(fonte))
        .filter((n) => !q || n.title.toLowerCase().includes(q))
        .slice(0, limite)
        .map((n) => ({ titulo: n.title, fonte: n.source, link: n.link, data: n.date ? new Date(n.date).toISOString() : undefined }));
      return ok(items);
    } catch (e) {
      return fail(e);
    }
  },
  READ_ONLY,
);

/** The notes tools (read/write the app's notes through the desktop bridge). */
const notas = NOTES_TOOLS.map((n) =>
  tool(n.name, n.description, n.shape, (args) => n.run(args as Record<string, unknown>), {
    annotations: { readOnlyHint: n.readOnly, destructiveHint: n.destructive ?? false },
  }),
);

export const SERVER_NAME = "casabrasa";

export const casaBrasaServer = createSdkMcpServer({
  name: SERVER_NAME,
  version: "0.1.0",
  tools: [cotacoes, intraday, calendario, noticias, ...notas],
});

export const TOOL_NAMES = [
  "cotacoes",
  "grafico_do_dia",
  "calendario_economico",
  "noticias",
  ...NOTES_TOOLS.map((n) => n.name),
].map(
  (n) => `mcp__${SERVER_NAME}__${n}`,
);

/** Friendly labels for the transcript. */
export const TOOL_LABELS: Record<string, string> = {
  cotacoes: "Cotações",
  grafico_do_dia: "Gráfico do dia",
  calendario_economico: "Calendário econômico",
  noticias: "Notícias",
  notas_listar: "Notas",
  notas_ler: "Lendo nota",
  notas_criar: "Criando nota",
  notas_editar: "Editando nota",
  notas_apagar: "Apagando nota",
  notas_abrir_anexo: "Abrindo anexo",
  notas_transcrever_audio: "Transcrevendo áudio",
  notas_anexar_arquivo: "Anexando arquivo",
};
