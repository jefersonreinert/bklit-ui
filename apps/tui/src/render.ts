import { marked } from "marked";
import { markedTerminal } from "marked-terminal";
import stringWidth from "string-width";
import wrapAnsi from "wrap-ansi";
import {
  BOARD,
  type CalEvent,
  calendar,
  dayRange,
  type NewsItem,
  news,
  type Quote,
  quotes,
  SHORT_NAMES,
  type Spark,
  sparks,
} from "./data.ts";
import { C, ink, signed } from "./theme.ts";

// ---------- markdown

marked.use(
  // biome-ignore lint/suspicious/noExplicitAny: marked-terminal's types lag marked's
  markedTerminal({
    reflowText: false,
    tab: 2,
    showSectionPrefix: false,
    firstHeading: ink.accentBold,
    heading: ink.accentBold,
    strong: ink.bold,
    em: ink.text.italic,
    codespan: ink.accent,
    code: ink.accent,
    blockquote: ink.muted.italic,
    link: ink.info,
    href: ink.info.underline,
    listitem: ink.text,
    paragraph: ink.text,
    table: ink.text,
    hr: ink.faint,
    del: ink.muted.strikethrough,
    tableOptions: {
      chars: {
        top: "─", "top-mid": "┬", "top-left": "╭", "top-right": "╮",
        bottom: "─", "bottom-mid": "┴", "bottom-left": "╰", "bottom-right": "╯",
        left: "│", "left-mid": "├", mid: "─", "mid-mid": "┼",
        right: "│", "right-mid": "┤", middle: "│",
      },
      style: { head: [], border: [] },
    },
  }) as never,
);

/** Markdown -> coloured terminal text (wrapped later to the viewport). */
export function markdown(src: string): string {
  try {
    return (marked.parse(src, { async: false }) as string).replace(/\n+$/, "");
  } catch {
    return ink.text(src);
  }
}

/** Wraps coloured text to `width` columns, keeping the colours. */
export function wrap(text: string, width: number): string[] {
  return wrapAnsi(text, Math.max(10, width), { hard: true, trim: false }).split("\n");
}

export const pad = (s: string, width: number, right = false) => {
  const gap = Math.max(0, width - stringWidth(s));
  return right ? " ".repeat(gap) + s : s + " ".repeat(gap);
};

// ---------- numbers

export const fmt = (n: number | undefined, digits = 2) =>
  n === undefined || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const pct = (n: number | undefined) =>
  n === undefined || !Number.isFinite(n) ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

const BARS = "▁▂▃▄▅▆▇█";

/** Closes -> a tiny line of block characters, coloured by the day's move. */
export function sparkline(closes: number[], width = 16, ref?: number, dir?: number): string {
  if (closes.length < 2) {
    return ink.faint("·".repeat(width));
  }
  const step = closes.length / width;
  const pts = Array.from({ length: width }, (_, i) => closes[Math.min(closes.length - 1, Math.floor(i * step))] ?? 0);
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const line = pts.map((v) => BARS[hi === lo ? 3 : Math.round(((v - lo) / (hi - lo)) * 7)]).join("");
  const last = closes[closes.length - 1] ?? 0;
  const base = ref ?? closes[0] ?? last;
  return signed(dir ?? last - base, line);
}

// ---------- panels (built locally, no AI)

const title = (t: string, note = "") =>
  `${ink.accentBold(t)}${note ? `  ${ink.muted(note)}` : ""}`;

function quoteRow(q: Quote | undefined, symbol: string, s: Spark | undefined, nameW: number) {
  const name = SHORT_NAMES[symbol] ?? q?.name ?? symbol;
  const digits = q?.digits ?? (q && q.price < 20 ? 4 : 2);
  const ch = q?.changePct ?? 0;
  return [
    "  ",
    pad(ink.fg(name), nameW),
    pad(ink.faint(symbol), 11),
    pad(ink.fg(fmt(q?.price, digits)), 13, true),
    "  ",
    pad(signed(ch, pct(q?.changePct)), 8, true),
    "  ",
    sparkline(s?.closes ?? [], 18, s?.prevClose ?? q?.prevClose, q?.changePct),
  ].join("");
}

export async function marketsPanel(extra: string[] = []): Promise<string> {
  const groups = extra.length ? [{ group: "Seleção", symbols: extra }, ...BOARD] : BOARD;
  const all = groups.flatMap((g) => g.symbols);
  const [qs, ss] = await Promise.all([quotes(all), sparks(all).catch(() => [] as Spark[])]);
  const qBy = new Map(qs.map((q) => [q.symbol, q]));
  const sBy = new Map(ss.map((s) => [s.symbol, s]));
  const lines = [title("Mercados", `Yahoo · atrasado · ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`)];
  for (const g of groups) {
    lines.push("", ink.muted(`  ${g.group.toUpperCase()}`));
    for (const sym of g.symbols) {
      lines.push(quoteRow(qBy.get(sym), sym, sBy.get(sym), 16));
    }
  }
  return lines.join("\n");
}

const IMPACT: Record<string, string> = {
  high: ink.down("●●●"),
  medium: ink.warn("●● ") ,
  low: ink.faint("●  "),
};

function eventRow(e: CalEvent) {
  const t = new Date(e.time);
  const when = e.allDay
    ? "dia todo"
    : t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const nums = [
    e.actual ? `${ink.muted("atual")} ${ink.fg(e.actual)}` : "",
    e.forecast ? `${ink.muted("prev.")} ${ink.text(e.forecast)}` : "",
    e.previous ? `${ink.muted("ant.")} ${ink.text(e.previous)}` : "",
  ]
    .filter(Boolean)
    .join(ink.faint("  ·  "));
  return `  ${pad(ink.text(when), 9)}${IMPACT[e.impact] ?? "   "}  ${pad(ink.accent(e.currency || "—"), 5)}${ink.fg(e.title)}${nums ? `\n${" ".repeat(23)}${nums}` : ""}`;
}

export async function calendarPanel(which: "hoje" | "amanha" | "semana" = "hoje", minImpact = "medium"): Promise<string> {
  const { from, to } = dayRange(which);
  const rank = { low: 0, medium: 1, high: 2 } as Record<string, number>;
  const events = (await calendar(from, to)).filter((e) => (rank[e.impact] ?? 0) >= (rank[minImpact] ?? 0));
  const label = { hoje: "hoje", amanha: "amanhã", semana: "próximos 7 dias" }[which];
  const lines = [title("Calendário econômico", `${label} · impacto ${minImpact === "high" ? "alto" : "médio e alto"}`)];
  if (!events.length) {
    lines.push("", ink.muted("  Nenhum evento."));
  }
  let day = "";
  for (const e of events.slice(0, 40)) {
    const d = new Date(e.time).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "short" });
    if (d !== day) {
      day = d;
      lines.push("", ink.muted(`  ${d.toUpperCase()}`));
    }
    lines.push(eventRow(e));
  }
  return lines.join("\n");
}

const ago = (t: number) => {
  if (!t) {
    return "";
  }
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 60) {
    return `há ${Math.max(1, m)} min`;
  }
  const h = Math.round(m / 60);
  return h < 24 ? `há ${h} h` : new Date(t).toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
};

export async function newsPanel(source?: string, limit = 12): Promise<string> {
  const items: NewsItem[] = (await news(source)).slice(0, limit);
  const lines = [title("Principais notícias", source ? `fonte: ${source}` : "MarketWatch · Bloomberg · Investing.com")];
  if (!items.length) {
    lines.push("", ink.muted("  Nenhuma notícia agora."));
  }
  items.forEach((n, i) => {
    lines.push(
      "",
      `  ${ink.faint(String(i + 1).padStart(2, " "))}  ${ink.fg(n.title)}`,
      `      ${ink.accentDim(n.source)} ${ink.faint("·")} ${ink.muted(ago(n.date))}  ${ink.faint(n.link)}`,
    );
  });
  return lines.join("\n");
}

export const HELP = [
  title("Comandos"),
  "",
  `  ${ink.accent("/mercados")} ${ink.muted("[símbolos]")}   painel de cotações com gráfico do dia`,
  `  ${ink.accent("/calendario")} ${ink.muted("[hoje|amanha|semana]")}   eventos econômicos`,
  `  ${ink.accent("/noticias")} ${ink.muted("[fonte]")}   manchetes (bloomberg, marketwatch, investing)`,
  `  ${ink.accent("/modelo")} ${ink.muted("[opus|sonnet|haiku]")}   troca o modelo da IA`,
  `  ${ink.accent("/nova")}   começa uma conversa nova`,
  `  ${ink.accent("/conversas")}   mostra ou esconde a lista de conversas`,
  `  ${ink.accent("/apagar")}   apaga a conversa aberta`,
  `  ${ink.accent("/limpar")}   limpa a tela da conversa`,
  `  ${ink.accent("/sair")}   fecha o app`,
  "",
  title("Teclas"),
  "",
  `  ${ink.fg("Enter")} enviar   ${ink.fg("Tab")} completar comando   ${ink.fg("↑ ↓")} histórico`,
  `  ${ink.fg("PgUp PgDn")} rolar   ${ink.fg("Ctrl+N")} nova conversa   ${ink.fg("Ctrl+O / Ctrl+P")} conversa anterior / próxima`,
  `  ${ink.fg("Ctrl+B")} lista de conversas   ${ink.fg("Esc")} parar a resposta   ${ink.fg("Ctrl+C")} sair`,
].join("\n");

export const COLORS = C;
