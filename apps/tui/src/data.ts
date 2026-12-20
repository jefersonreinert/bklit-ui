/**
 * Market data for the TUI: the same public Worker the dashboard uses
 * (quotes, intraday spark, economic calendar) and the news RSS feeds.
 * Read-only: nothing here writes anywhere.
 */

const WORKER =
  process.env.CASA_BRASA_MARKETS ?? "https://casa-brasa-markets.casabrasa.workers.dev";

export interface Quote {
  symbol: string;
  name?: string;
  price: number;
  prevClose?: number;
  change?: number;
  changePct?: number;
  currency?: string;
  digits?: number;
  marketState?: string;
}

export interface Spark {
  symbol: string;
  closes: number[];
  price?: number;
  prevClose?: number;
  currency?: string;
}

export interface CalEvent {
  id: string;
  time: string;
  allDay?: boolean;
  currency: string;
  impact: "low" | "medium" | "high" | string;
  title: string;
  actual?: string;
  forecast?: string;
  previous?: string;
}

export interface NewsItem {
  title: string;
  link: string;
  source: string;
  date: number;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${WORKER}${path}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    throw new Error(`dados de mercado indisponíveis (${res.status})`);
  }
  return (await res.json()) as T;
}

const list = (symbols: string[]) =>
  encodeURIComponent([...new Set(symbols.map((s) => s.trim()).filter(Boolean))].slice(0, 40).join(","));

export async function quotes(symbols: string[]): Promise<Quote[]> {
  const data = await getJson<{ quotes?: Quote[] }>(`/quotes?symbols=${list(symbols)}`);
  return data.quotes ?? [];
}

export async function sparks(symbols: string[]): Promise<Spark[]> {
  const data = await getJson<{ sparks?: Spark[] }>(`/spark?symbols=${list(symbols)}`);
  return data.sparks ?? [];
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Events from `from` to `to` (inclusive), both local days. */
export async function calendar(from: Date, to: Date): Promise<CalEvent[]> {
  const data = await getJson<{ events?: CalEvent[] }>(`/calendar?from=${ymd(from)}&to=${ymd(to)}`);
  return (data.events ?? []).sort((a, b) => a.time.localeCompare(b.time));
}

export function dayRange(which: "hoje" | "amanha" | "semana") {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (which === "amanha") {
    start.setDate(start.getDate() + 1);
    return { from: start, to: start };
  }
  if (which === "semana") {
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { from: start, to: end };
  }
  return { from: start, to: start };
}

// ---------- news (RSS)

const FEEDS = [
  { name: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories" },
  { name: "Bloomberg", url: "https://feeds.bloomberg.com/markets/news.rss" },
  { name: "Investing.com", url: "https://www.investing.com/rss/news.rss" },
];

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .trim();

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m?.[1] ? decode(m[1]) : "";
};

async function feed(name: string, url: string): Promise<NewsItem[]> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15_000),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; CasaBrasaTUI/0.1)" },
  });
  if (!res.ok) {
    return [];
  }
  const xml = await res.text();
  return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map((m) => {
    const item = m[0];
    const date = Date.parse(tag(item, "pubDate") || tag(item, "dc:date"));
    return {
      title: tag(item, "title"),
      link: tag(item, "link"),
      source: name,
      date: Number.isFinite(date) ? date : 0,
    };
  });
}

let newsCache: { at: number; items: NewsItem[] } | null = null;

/** Latest headlines of all feeds, newest first (cached for 2 minutes). */
export async function news(source?: string): Promise<NewsItem[]> {
  if (!newsCache || Date.now() - newsCache.at > 120_000) {
    const all = await Promise.allSettled(FEEDS.map((f) => feed(f.name, f.url)));
    const items = all
      .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
      .filter((i) => i.title)
      .sort((a, b) => b.date - a.date);
    newsCache = { at: Date.now(), items };
  }
  const s = source?.toLowerCase();
  return s ? newsCache.items.filter((i) => i.source.toLowerCase().includes(s)) : newsCache.items;
}

// ---------- the default market board

export const BOARD: { group: string; symbols: string[] }[] = [
  { group: "Índices", symbols: ["^GSPC", "^IXIC", "^DJI", "^BVSP", "^GDAXI", "^FTSE", "^N225"] },
  { group: "Forex", symbols: ["EURUSD=X", "GBPUSD=X", "USDJPY=X", "BRL=X"] },
  { group: "Commodities", symbols: ["GC=F", "CL=F"] },
  { group: "Cripto", symbols: ["BTC-USD", "ETH-USD"] },
];

export const SHORT_NAMES: Record<string, string> = {
  "^GSPC": "S&P 500",
  "^IXIC": "Nasdaq",
  "^DJI": "Dow Jones",
  "^BVSP": "Ibovespa",
  "^GDAXI": "DAX",
  "^FTSE": "FTSE 100",
  "^N225": "Nikkei 225",
  "EURUSD=X": "EUR/USD",
  "GBPUSD=X": "GBP/USD",
  "USDJPY=X": "USD/JPY",
  "BRL=X": "USD/BRL",
  "GC=F": "Ouro",
  "CL=F": "Petróleo WTI",
  "BTC-USD": "Bitcoin",
  "ETH-USD": "Ethereum",
};
