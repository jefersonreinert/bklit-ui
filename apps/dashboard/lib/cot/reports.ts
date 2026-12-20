/**
 * The three CFTC Commitments of Traders reports the app reads, as one
 * shape: each week has the open interest and, per trader group, the long
 * and short contracts (futures only).
 *
 *   legacy  every market: non-commercial / commercial / small traders
 *   tff     financial futures (currencies, indices, bitcoin): dealers,
 *           asset managers, leveraged funds, other, small
 *   disagg  commodities (metals, energy): producers, swap dealers,
 *           managed money, other, small
 */

import { fetchCftcZip } from "./zip";

export type CotReport = "legacy" | "tff" | "disagg";

export interface CotWeek {
  /** Report date (Tuesday), UTC ms */
  t: number;
  oi: number;
  /** Long contracts per group (order of REPORT_GROUPS[report]) */
  l: number[];
  /** Short contracts per group */
  s: number[];
}

export type GroupRole = "spec" | "hedge" | "real" | "other" | "small";

export interface CotGroupDef {
  key: string;
  label: string;
  short: string;
  role: GroupRole;
  /** What the group is, for the tooltip */
  about: string;
  /** Socrata column names: long / short */
  long: RegExp;
  shortCol: RegExp;
}

const col = (prefix: string, side: "long" | "short") =>
  new RegExp(`^${prefix}_positions_${side}(_all)?$`);

export const REPORT_GROUPS: Record<CotReport, CotGroupDef[]> = {
  legacy: [
    {
      key: "nc",
      label: "Especuladores (não comerciais)",
      short: "Especuladores",
      role: "spec",
      about: "Fundos e grandes operadores que buscam lucro com a direção do preço.",
      long: col("noncomm(?:ercial)?", "long"),
      shortCol: col("noncomm(?:ercial)?", "short"),
    },
    {
      key: "c",
      label: "Comerciais (hedgers)",
      short: "Comerciais",
      role: "hedge",
      about: "Empresas que usam o mercado para se proteger; costumam ficar do lado oposto.",
      long: col("comm(?:ercial)?", "long"),
      shortCol: col("comm(?:ercial)?", "short"),
    },
    {
      key: "nr",
      label: "Pequenos operadores",
      short: "Pequenos",
      role: "small",
      about: "Posições abaixo do limite de reporte da CFTC (varejo).",
      long: col("nonrep(?:t|ortable)", "long"),
      shortCol: col("nonrep(?:t|ortable)", "short"),
    },
  ],
  tff: [
    {
      key: "lev",
      label: "Fundos alavancados",
      short: "Alavancados",
      role: "spec",
      about: "Hedge funds e CTAs: o dinheiro especulativo mais rápido.",
      long: col("lev_money", "long"),
      shortCol: col("lev_money", "short"),
    },
    {
      key: "am",
      label: "Gestores de ativos",
      short: "Gestores",
      role: "real",
      about: "Fundos de pensão, seguradoras e fundos mútuos: dinheiro de longo prazo.",
      long: col("asset_mgr", "long"),
      shortCol: col("asset_mgr", "short"),
    },
    {
      key: "dealer",
      label: "Bancos (dealers)",
      short: "Bancos",
      role: "hedge",
      about: "Bancos que fazem mercado; normalmente do lado oposto dos clientes.",
      long: col("dealer", "long"),
      shortCol: col("dealer", "short"),
    },
    {
      key: "other",
      label: "Outros reportáveis",
      short: "Outros",
      role: "other",
      about: "Empresas e tesourarias que não se encaixam nas outras categorias.",
      long: col("other_rept", "long"),
      shortCol: col("other_rept", "short"),
    },
    {
      key: "nr",
      label: "Pequenos operadores",
      short: "Pequenos",
      role: "small",
      about: "Posições abaixo do limite de reporte da CFTC (varejo).",
      long: col("nonrep(?:t|ortable)", "long"),
      shortCol: col("nonrep(?:t|ortable)", "short"),
    },
  ],
  disagg: [
    {
      key: "mm",
      label: "Managed money (fundos)",
      short: "Fundos",
      role: "spec",
      about: "Hedge funds e CTAs registrados: os especuladores das commodities.",
      long: col("m_money", "long"),
      shortCol: col("m_money", "short"),
    },
    {
      key: "pm",
      label: "Produtores e comerciantes",
      short: "Produtores",
      role: "hedge",
      about: "Mineradoras, petroleiras, refinarias e tradings que fazem hedge.",
      long: col("prod_merc", "long"),
      shortCol: col("prod_merc", "short"),
    },
    {
      key: "sw",
      label: "Swap dealers",
      short: "Swaps",
      role: "real",
      about: "Bancos que vendem swaps de commodities e se protegem no futuro.",
      long: /^swap_{1,2}positions_long(_all)?$/,
      shortCol: /^swap_{1,2}positions_short(_all)?$/,
    },
    {
      key: "other",
      label: "Outros reportáveis",
      short: "Outros",
      role: "other",
      about: "Outros grandes operadores reportáveis.",
      long: col("other_rept", "long"),
      shortCol: col("other_rept", "short"),
    },
    {
      key: "nr",
      label: "Pequenos operadores",
      short: "Pequenos",
      role: "small",
      about: "Posições abaixo do limite de reporte da CFTC (varejo).",
      long: col("nonrep(?:t|ortable)", "long"),
      shortCol: col("nonrep(?:t|ortable)", "short"),
    },
  ],
};

export const REPORT_NAME: Record<CotReport, string> = {
  legacy: "Legacy COT",
  tff: "Traders in Financial Futures",
  disagg: "Disaggregated COT",
};

/** Index of the speculator / hedger group of a report. */
export const roleIndex = (report: CotReport, role: GroupRole) =>
  REPORT_GROUPS[report].findIndex((g) => g.role === role);

/** Socrata datasets (futures only). */
export const DATASET: Record<CotReport, string> = {
  legacy: "6dca-aqww",
  tff: "gpe5-46if",
  disagg: "72hh-3qpy",
};

const BASE = "https://publicreporting.cftc.gov/resource";
const DATE = "report_date_as_yyyy_mm_dd";
const CODE = "cftc_contract_market_code";

type Raw = Record<string, string | undefined>;

const columnsMemo = new Map<CotReport, string[]>();
let apiDownUntil = 0;

async function getJson(url: URL, timeoutMs: number) {
  // AbortController + setTimeout: also works in the Convex runtime
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      throw new Error(`CFTC ${res.status}`);
    }
    return (await res.json()) as Raw[];
  } finally {
    clearTimeout(timer);
  }
}

/** Column names of a dataset (read from one row, then remembered). */
async function columns(report: CotReport) {
  const hit = columnsMemo.get(report);
  if (hit) {
    return hit;
  }
  const url = new URL(`${BASE}/${DATASET[report]}.json`);
  url.searchParams.set("$limit", "1");
  url.searchParams.set("$order", `${DATE} DESC`);
  const [row] = await getJson(url, 20_000);
  const names = Object.keys(row ?? {});
  if (!names.length) {
    throw new Error("CFTC: dataset vazio");
  }
  columnsMemo.set(report, names);
  return names;
}

interface Plan {
  oi: string;
  long: string[];
  short: string[];
}

async function plan(report: CotReport): Promise<Plan> {
  const names = await columns(report);
  const find = (re: RegExp) => names.find((n) => re.test(n)) ?? "";
  const groups = REPORT_GROUPS[report];
  return {
    oi: find(/^open_interest_all$/),
    long: groups.map((g) => find(g.long)),
    short: groups.map((g) => find(g.shortCol)),
  };
}

const num = (v: string | undefined) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/**
 * Weekly rows of one report for some markets between two dates
 * (YYYY-MM-DD, inclusive), by CFTC code, oldest first.
 */
export async function fetchCftc(
  report: CotReport,
  codes: string[],
  from: string,
  to?: string,
  timeoutMs = 45_000
): Promise<Map<string, CotWeek[]>> {
  try {
    if (Date.now() < apiDownUntil) {
      throw new Error("CFTC API fora do ar");
    }
    return await fetchApi(report, codes, from, to, timeoutMs);
  } catch (apiError) {
    // skip the API for 10 minutes: straight to the zips
    apiDownUntil = Date.now() + 10 * 60 * 1000;
    // API down: the yearly zip files of cftc.gov (another server)
    const groups = REPORT_GROUPS[report];
    try {
      return await fetchCftcZip(
        report,
        { long: groups.map((g) => g.long), short: groups.map((g) => g.shortCol) },
        codes,
        from,
        to ?? new Date().toISOString().slice(0, 10)
      );
    } catch {
      throw apiError;
    }
  }
}

async function fetchApi(
  report: CotReport,
  codes: string[],
  from: string,
  to: string | undefined,
  timeoutMs: number
): Promise<Map<string, CotWeek[]>> {
  const p = await plan(report);
  const select = [DATE, CODE, p.oi, ...p.long, ...p.short].filter(Boolean);
  const where = [
    `${DATE} >= '${from}'`,
    ...(to ? [`${DATE} <= '${to}T23:59:59'`] : []),
    `${CODE} in(${codes.map((c) => `'${c}'`).join(",")})`,
  ].join(" AND ");
  const url = new URL(`${BASE}/${DATASET[report]}.json`);
  url.searchParams.set("$select", [...new Set(select)].join(","));
  url.searchParams.set("$where", where);
  url.searchParams.set("$order", `${DATE} ASC`);
  url.searchParams.set("$limit", "50000");
  const raw = await getJson(url, timeoutMs);
  const byCode = new Map<string, Map<number, CotWeek>>();
  for (const r of raw) {
    const code = r[CODE] ?? "";
    const t = Date.parse(`${(r[DATE] ?? "").slice(0, 10)}T00:00:00Z`);
    if (!(code && Number.isFinite(t))) {
      continue;
    }
    const weeks = byCode.get(code) ?? new Map<number, CotWeek>();
    weeks.set(t, {
      t,
      oi: num(r[p.oi]),
      l: p.long.map((c) => (c ? num(r[c]) : 0)),
      s: p.short.map((c) => (c ? num(r[c]) : 0)),
    });
    byCode.set(code, weeks);
  }
  const out = new Map<string, CotWeek[]>();
  for (const [code, weeks] of byCode) {
    out.set(
      code,
      [...weeks.values()].sort((a, b) => a.t - b.t)
    );
  }
  return out;
}

/**
 * When the newest report should be out: the Tuesday before the last
 * Friday 20:30 UTC release (15:30 New York). Holidays delay it a few days.
 */
export function expectedLatest(now = Date.now()): number {
  const d = new Date(now);
  const release = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 20, 30)
  );
  // back to the last Friday release at or before now
  const back = (release.getUTCDay() - 5 + 7) % 7;
  release.setUTCDate(release.getUTCDate() - back);
  if (release.getTime() > now) {
    release.setUTCDate(release.getUTCDate() - 7);
  }
  return Date.UTC(
    release.getUTCFullYear(),
    release.getUTCMonth(),
    release.getUTCDate() - 3
  );
}
