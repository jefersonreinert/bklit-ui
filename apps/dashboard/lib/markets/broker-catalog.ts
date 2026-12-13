"use client";

import { useEffect, useState } from "react";
import { type AssetIdentity, brokerAsset } from "./broker-asset";
import { siteUrl } from "./site-url";

/**
 * Every symbol of the broker the MT5 collector is logged into, from the
 * CasaBrasaSymbolScan EA (relay /mt5/catalog?compact=1, ~200 KB gzip),
 * kept on the device for a day in Cache Storage (it is ~2 MB as text: in
 * localStorage it filled Safari's 5 MB and broke other screens).
 * Each one comes with its identity (kind, clean ticker, the app symbol
 * for its logo) and a group for the list.
 */

export interface BrokerItem extends AssetIdentity {
  /** Broker symbol ("AAPL.NAS") */
  s: string;
  name: string;
  path: string;
  isin: string;
  exchange: string;
  sector: string;
  country: string;
  digits: number;
  /** List group ("Forex", "Ações · Nasdaq"...) */
  group: string;
}

export interface BrokerCatalog {
  server: string;
  company: string;
  items: BrokerItem[];
  /** broker symbol → item */
  bySymbol: Map<string, BrokerItem>;
}

const CACHE_NAME = "cb-broker-catalog";
const CACHE_URL = "/__cb/broker-catalog";

async function readCache(): Promise<{ at: number; raw: Raw } | null> {
  try {
    if (typeof caches === "undefined") {
      return null;
    }
    const res = await (await caches.open(CACHE_NAME)).match(CACHE_URL);
    return res ? ((await res.json()) as { at: number; raw: Raw }) : null;
  } catch {
    return null;
  }
}

async function writeCache(raw: Raw) {
  try {
    if (typeof caches === "undefined") {
      return;
    }
    await (await caches.open(CACHE_NAME)).put(
      CACHE_URL,
      Response.json({ at: Date.now(), raw })
    );
  } catch {
    // no space / blocked: kept in memory only
  }
}
const DAY = 24 * 60 * 60 * 1000;

const GROUP_ORDER = [
  "Forex",
  "Índices",
  "Commodities",
  "Cripto",
  "Títulos",
  "Outros",
];

const KIND_GROUP: Record<string, string> = {
  forex: "Forex",
  index: "Índices",
  commodity: "Commodities",
  crypto: "Cripto",
  bond: "Títulos",
  other: "Outros",
};

const CFD = / CFD$/i;

interface Raw {
  server: string;
  company: string;
  time: number;
  fields: string[];
  rows: unknown[][];
}

function build(raw: Raw): BrokerCatalog {
  const at = (name: string) => raw.fields.indexOf(name);
  const f = {
    s: at("s"),
    desc: at("desc"),
    path: at("path"),
    isin: at("isin"),
    exchange: at("exchange"),
    sector: at("sector"),
    b: at("b_cur"),
    q: at("q_cur"),
    dig: at("dig"),
    country: at("country"),
  };
  const str = (r: unknown[], i: number) =>
    i >= 0 && typeof r[i] === "string" ? (r[i] as string) : "";
  const items: BrokerItem[] = raw.rows.map((r) => {
    const s = str(r, f.s);
    const path = str(r, f.path);
    const isin = str(r, f.isin);
    const id = brokerAsset(s, {
      path,
      isin,
      baseCur: str(r, f.b),
      quoteCur: str(r, f.q),
    });
    const parts = path.split("\\");
    const group =
      id.kind === "stock"
        ? `Ações · ${parts.length > 2 ? parts[1] : "outras"}`
        : (KIND_GROUP[id.kind] ?? "Outros");
    return {
      ...id,
      s,
      name: str(r, f.desc).replace(CFD, ""),
      path,
      isin,
      exchange: str(r, f.exchange),
      sector: str(r, f.sector),
      country: str(r, f.country),
      digits: typeof r[f.dig] === "number" ? (r[f.dig] as number) : 2,
      group,
    };
  });
  return {
    server: raw.server,
    company: raw.company,
    items,
    bySymbol: new Map(items.map((i) => [i.s, i])),
  };
}

let memo: BrokerCatalog | null = null;
let loading: Promise<BrokerCatalog | null> | null = null;

async function fetchCatalog(): Promise<Raw | null> {
  try {
    const res = await fetch(`${siteUrl()}/mt5/catalog?compact=1`);
    if (!res.ok) {
      return null;
    }
    const list = (await res.json()) as Raw[];
    // The broker with most symbols (one collector today)
    return list.sort((a, b) => b.rows.length - a.rows.length)[0] ?? null;
  } catch {
    return null;
  }
}

function loadCatalog(): Promise<BrokerCatalog | null> {
  if (memo) {
    return Promise.resolve(memo);
  }
  loading ??= (async () => {
    let raw: Raw | null = null;
    let stale = true;
    const cached = await readCache();
    if (cached?.raw) {
      raw = cached.raw;
      stale = Date.now() - cached.at > DAY;
    }
    if (!raw || stale) {
      const fresh = await fetchCatalog();
      if (fresh) {
        raw = fresh;
        await writeCache(fresh);
      }
    }
    memo = raw ? build(raw) : null;
    loading = null;
    return memo;
  })();
  return loading;
}

/** The broker catalog (null: not available; undefined: loading). */
export function useBrokerCatalog(): BrokerCatalog | null | undefined {
  const [cat, setCat] = useState<BrokerCatalog | null | undefined>(
    memo ?? undefined
  );
  useEffect(() => {
    let alive = true;
    loadCatalog().then((c) => {
      if (alive) {
        setCat(c);
      }
    });
    return () => {
      alive = false;
    };
  }, []);
  return cat;
}

export interface BrokerGroup {
  name: string;
  items: BrokerItem[];
}

/** Groups for the list: Forex, Índices…, then stocks by exchange (largest first). */
export function brokerGroups(cat: BrokerCatalog): BrokerGroup[] {
  const map = new Map<string, BrokerItem[]>();
  for (const i of cat.items) {
    const list = map.get(i.group) ?? [];
    list.push(i);
    map.set(i.group, list);
  }
  const groups = [...map.entries()].map(([name, items]) => ({
    name,
    items: items.sort((a, b) => a.ticker.localeCompare(b.ticker)),
  }));
  const rank = (g: BrokerGroup) => {
    const k = GROUP_ORDER.indexOf(g.name);
    return k >= 0 ? k : GROUP_ORDER.length - 1;
  };
  return groups.sort((a, b) => {
    const sa = a.name.startsWith("Ações");
    const sb = b.name.startsWith("Ações");
    if (sa !== sb) {
      return sa ? 1 : -1;
    }
    if (sa) {
      return b.items.length - a.items.length;
    }
    return rank(a) - rank(b);
  });
}

/** Search by ticker, broker symbol, name or ISIN. */
export function searchBroker(cat: BrokerCatalog, q: string, limit = 50) {
  const t = q.trim().toUpperCase();
  if (!t) {
    return [];
  }
  const starts: BrokerItem[] = [];
  const contains: BrokerItem[] = [];
  for (const i of cat.items) {
    if (
      i.ticker.startsWith(t) ||
      i.s.toUpperCase().startsWith(t) ||
      i.isin === t
    ) {
      starts.push(i);
    } else if (i.name.toUpperCase().includes(t)) {
      contains.push(i);
    }
    if (starts.length >= limit) {
      break;
    }
  }
  return [...starts, ...contains].slice(0, limit);
}
