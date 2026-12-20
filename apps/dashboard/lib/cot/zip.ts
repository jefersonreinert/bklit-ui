/**
 * Second CFTC source: the yearly zip files at cftc.gov/files/dea/history
 * (the same files the cot_reports Python package reads). Used when the
 * Socrata API is down. Web-standard only (fetch + DecompressionStream), so
 * it runs on Node, Cloudflare Workers and Convex Node actions.
 */

import type { CotReport, CotWeek } from "./reports";

const BASE = "https://www.cftc.gov/files/dea/history";

/** Yearly file prefix (name = prefix + year + ".zip"). */
const YEARLY: Record<CotReport, string> = {
  legacy: "deacot",
  tff: "fut_fin_txt_",
  disagg: "fut_disagg_txt_",
};

/** Before 2017 some years only exist inside one history file. */
const HISTORY: Record<CotReport, string> = {
  legacy: "deacot1986_2016",
  tff: "fin_fut_txt_2006_2016",
  disagg: "fut_disagg_txt_hist_2006_2016",
};

/** "Noncommercial Positions-Long (All)" → "noncommercial_positions_long_all" */
export const normHeader = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/** One CSV line (quoted fields may hold commas). */
export function csvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/** The first file of a zip, as a stream of its (deflated) bytes. */
function firstEntry(buf: Uint8Array): ReadableStream<Uint8Array> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // end of central directory: last 0x06054b50 in the tail
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error("zip inválido");
  }
  const cd = dv.getUint32(eocd + 16, true);
  if (dv.getUint32(cd, true) !== 0x02014b50) {
    throw new Error("zip inválido");
  }
  const method = dv.getUint16(cd + 10, true);
  const size = dv.getUint32(cd + 20, true);
  const local = dv.getUint32(cd + 42, true);
  const start =
    local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
  const data = buf.slice(start, start + size);
  const raw = new Blob([data]).stream();
  if (method === 0) {
    return raw;
  }
  if (method !== 8) {
    throw new Error(`zip: compressão ${method}`);
  }
  return raw.pipeThrough(new DecompressionStream("deflate-raw"));
}

async function download(name: string, timeoutMs: number) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/${name}.zip`, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (CasaBrasa COT)" },
    });
    if (!res.ok) {
      throw new Error(`CFTC zip ${res.status}`);
    }
    return new Uint8Array(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

export interface ZipPlan {
  /** Column regexps: long / short per group */
  long: RegExp[];
  short: RegExp[];
}

/**
 * Rows of some markets from one zip, streamed line by line (the legacy
 * file is ~20 MB of text: only the wanted markets are kept).
 */
async function readZip(
  name: string,
  plan: ZipPlan,
  codes: Set<string>,
  from: number,
  to: number,
  timeoutMs: number
) {
  const buf = await download(name, timeoutMs);
  const reader = firstEntry(buf)
    .pipeThrough(
      new TextDecoderStream("latin1") as unknown as TransformStream<Uint8Array, string>
    )
    .getReader();
  const out = new Map<string, Map<number, CotWeek>>();
  let head: string[] | null = null;
  let iDate = -1;
  let iCode = -1;
  let iOi = -1;
  let iLong: number[] = [];
  let iShort: number[] = [];
  let rest = "";
  const take = (line: string) => {
    if (!line.trim()) {
      return;
    }
    const f = csvLine(line);
    if (!head) {
      head = f.map(normHeader);
      const h = head;
      iDate = h.findIndex((x) =>
        /^(report_date_as|as_of_date_in_form)_yyyy_mm_dd$/.test(x)
      );
      iCode = h.indexOf("cftc_contract_market_code");
      iOi = h.indexOf("open_interest_all");
      iLong = plan.long.map((re) => h.findIndex((x) => re.test(x)));
      iShort = plan.short.map((re) => h.findIndex((x) => re.test(x)));
      if (iDate < 0 || iCode < 0) {
        throw new Error("zip: cabeçalho desconhecido");
      }
      return;
    }
    const code = (f[iCode] ?? "").trim();
    if (!codes.has(code)) {
      return;
    }
    const t = Date.parse(`${(f[iDate] ?? "").trim().slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(t) || t < from || t > to) {
      return;
    }
    const n = (i: number) => {
      const x = i >= 0 ? Number((f[i] ?? "").trim()) : 0;
      return Number.isFinite(x) ? x : 0;
    };
    const weeks = out.get(code) ?? new Map<number, CotWeek>();
    weeks.set(t, {
      t,
      oi: n(iOi),
      l: iLong.map(n),
      s: iShort.map(n),
    });
    out.set(code, weeks);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    rest += value;
    let nl = rest.indexOf("\n");
    while (nl >= 0) {
      take(rest.slice(0, nl).replace(/\r$/, ""));
      rest = rest.slice(nl + 1);
      nl = rest.indexOf("\n");
    }
  }
  take(rest);
  return out;
}

/**
 * Weekly rows of one report between two dates from the yearly zips
 * (history file for years the CFTC only ships inside it).
 */
export async function fetchCftcZip(
  report: CotReport,
  plan: ZipPlan,
  codes: string[],
  fromDay: string,
  toDay: string,
  timeoutMs = 90_000
): Promise<Map<string, CotWeek[]>> {
  const from = Date.parse(`${fromDay}T00:00:00Z`);
  const to = Date.parse(`${toDay}T23:59:59Z`);
  const set = new Set(codes);
  const merged = new Map<string, Map<number, CotWeek>>();
  const add = (m: Map<string, Map<number, CotWeek>>) => {
    for (const [code, weeks] of m) {
      const into = merged.get(code) ?? new Map<number, CotWeek>();
      for (const [t, w] of weeks) {
        into.set(t, w);
      }
      merged.set(code, into);
    }
  };
  const y0 = new Date(from).getUTCFullYear();
  const y1 = new Date(to).getUTCFullYear();
  const years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i);
  // 4 years at a time (each legacy file is ~3 MB zipped, ~20 MB of text)
  const missing: number[] = [];
  for (let i = 0; i < years.length; i += 4) {
    const part = years.slice(i, i + 4);
    const got = await Promise.allSettled(
      part.map((y) =>
        readZip(`${YEARLY[report]}${y}`, plan, set, from, to, timeoutMs)
      )
    );
    got.forEach((r, k) => {
      const y = part[k] ?? 0;
      if (r.status === "fulfilled") {
        add(r.value);
      } else if (y >= 2017) {
        throw r.reason;
      } else {
        missing.push(y);
      }
    });
  }
  if (missing.length) {
    // older years with no yearly file: the 2006/1986–2016 history file
    add(await readZip(HISTORY[report], plan, set, from, to, timeoutMs * 2));
  }
  const out = new Map<string, CotWeek[]>();
  for (const [code, weeks] of merged) {
    out.set(
      code,
      [...weeks.values()].sort((a, b) => a.t - b.t)
    );
  }
  return out;
}
