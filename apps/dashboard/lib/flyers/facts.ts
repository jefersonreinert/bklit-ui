/**
 * What a wine flyer says. Every fact is plain text, keeps where it came
 * from, and stays "to confirm" until someone of the bar checks it: only
 * then can the flyer be approved and printed without the draft mark.
 */

export const FACTS = [
  { key: "name", label: "Nome", max: 80 },
  { key: "region", label: "Região (linha grande)", max: 60 },
  { key: "appellation", label: "Denominação", max: 120 },
  { key: "quality", label: "Classificação", max: 60 },
  { key: "vintage", label: "Safra", max: 20 },
  { key: "estate", label: "Vinícola ou propriedade", max: 80 },
  { key: "style", label: "Estilo", max: 40 },
  { key: "grape", label: "Uvas", max: 160 },
  { key: "origin", label: "Origem", max: 120 },
  { key: "aging", label: "Envelhecimento", max: 120 },
  { key: "tasting", label: "Notas de degustação", max: 220 },
  { key: "pairing", label: "Harmonização", max: 220 },
  { key: "alcohol", label: "Teor alcoólico", max: 20 },
  { key: "size", label: "Tamanho da garrafa", max: 20 },
  { key: "country", label: "País", max: 40 },
  { key: "text", label: "Texto sobre o vinho", max: 900 },
  { key: "editionTitle", label: "Destaque (título)", max: 40 },
  { key: "editionText", label: "Destaque (texto)", max: 200 },
  { key: "producedBy", label: "Produzido e engarrafado por", max: 120 },
  { key: "ean", label: "Código de barras", max: 14 },
] as const;

export type FactKey = (typeof FACTS)[number]["key"];
export type Facts = Partial<Record<FactKey, string>>;

const MAX = new Map<string, number>(FACTS.map((f) => [f.key, f.max]));
export const isFact = (k: string): k is FactKey => MAX.has(k);

/** Only known facts, trimmed, without empty ones. */
export function cleanFacts(input: Record<string, string>): Facts {
  const out: Facts = {};
  for (const [k, v] of Object.entries(input)) {
    if (!isFact(k)) {
      continue;
    }
    const s = (
      k === "text"
        ? v.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n")
        : v.replace(/\s+/g, " ")
    )
      .trim()
      .slice(0, MAX.get(k));
    if (s) {
      out[k] = s;
    }
  }
  return out;
}

/** Where a fact came from, as shown in the editor. */
export const SOURCE_LABEL: Record<string, string> = {
  dispenser: "Wine Monitor",
  pos: "Produto do POS",
  stock: "Item de estoque",
  owner: "Escrito à mão",
  label: "Lido no rótulo",
  web: "Internet",
  ai: "Sugestão da IA, sem fonte",
};

const COUNTRY: Record<string, string> = {
  MLT: "Malta", ITA: "Italy", FRA: "France", ESP: "Spain", PRT: "Portugal",
  DEU: "Germany", GER: "Germany", AUT: "Austria", GRC: "Greece", GEO: "Georgia",
  LBN: "Lebanon", CYP: "Cyprus", ZAF: "South Africa", AUS: "Australia",
  NZL: "New Zealand", ARG: "Argentina", CHL: "Chile", URY: "Uruguay",
  USA: "United States", BRA: "Brazil", CHN: "China", HUN: "Hungary",
  GBR: "United Kingdom",
};

const STYLE: Record<string, string> = {
  red: "Red Wine", white: "White Wine", rose: "Rosé Wine",
  "rosé": "Rosé Wine", orange: "Orange Wine", sparkling: "Sparkling Wine",
  dessert: "Dessert Wine", sweet: "Dessert Wine",
};

const SMALL = new Set(["di", "de", "del", "della", "du", "des", "la", "le", "and", "et", "e", "y"]);

/** "MARSOVIN ANTONIN" → "Marsovin Antonin"; mixed case stays as typed. */
export function properCase(s: string) {
  const t = s.replace(/\s+/g, " ").trim();
  if (t !== t.toUpperCase()) {
    return t;
  }
  return t
    .toLowerCase()
    .split(" ")
    .map((w, i) =>
      i && SMALL.has(w) ? w : w.replace(/(^|[-'’(/+,])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
    )
    .join(" ");
}

export const sizeText = (ml: number) =>
  ml >= 1000 ? `${ml / 1000} L` : `${ml / 10} cl`;

export interface PrefillIn {
  dispenser?: {
    name: string;
    vintage?: string;
    origin?: string;
    title1?: string;
    title2?: string;
    description?: string;
    volumeMl?: number;
  } | null;
  product?: {
    name: string;
    description?: string;
    category?: string;
    country?: string;
    abv?: number;
    barcode?: string;
    wine?: {
      color?: string;
      country?: string;
      region?: string;
      grape?: string;
      producer?: string;
      vintage?: string;
      bottleMl?: number;
    };
  } | null;
  item?: {
    name: string;
    country?: string;
    abv?: number;
    unit: string;
    size: number;
    barcodes: string[];
  } | null;
}

/**
 * First version of a flyer from what the bar already has. The bar's own
 * records win; what only the dispensers' portal says stays to confirm (its
 * texts have typos, and its "producer" is the importer, so it is not used).
 */
export function prefill({ dispenser: d, product: p, item }: PrefillIn) {
  const facts: Record<string, string> = {};
  const sources: Record<string, string> = {};
  const put = (k: FactKey, v: string | number | undefined, from: string) => {
    const s = v === undefined || v === 0 ? "" : String(v).trim();
    if (s && !facts[k]) {
      facts[k] = s;
      sources[k] = from;
    }
  };
  const w = p?.wine;
  put("name", p ? properCase(p.name) : undefined, "pos");
  put("name", item ? properCase(item.name) : undefined, "stock");
  put("name", d ? properCase(d.title1 || d.name) : undefined, "dispenser");
  put("country", w?.country || p?.country, "pos");
  put("country", item?.country, "stock");
  const code = d?.origin?.trim().toUpperCase() ?? "";
  put("country", COUNTRY[code] ?? properCase(code), "dispenser");
  put("region", w?.region, "pos");
  put("estate", w?.producer, "pos");
  put("grape", w?.grape, "pos");
  put("grape", properCase(d?.title2 || d?.description || ""), "dispenser");
  put("vintage", w?.vintage, "pos");
  put("vintage", d?.vintage, "dispenser");
  put("style", STYLE[w?.color ?? ""], "pos");
  put("alcohol", p?.abv ? `${p.abv}% vol.` : undefined, "pos");
  put("alcohol", item?.abv ? `${item.abv}% vol.` : undefined, "stock");
  put("size", item?.unit === "ml" ? sizeText(item.size) : undefined, "stock");
  put("size", w?.bottleMl ? sizeText(w.bottleMl) : undefined, "pos");
  put("size", d?.volumeMl ? sizeText(d.volumeMl) : undefined, "dispenser");
  put("text", p?.description, "pos");
  put("ean", item?.barcodes[0], "stock");
  put("ean", p?.barcode, "pos");
  const clean = cleanFacts(facts);
  const unsure = Object.keys(clean).filter((k) => sources[k] === "dispenser");
  return { facts: clean, sources, unsure };
}
