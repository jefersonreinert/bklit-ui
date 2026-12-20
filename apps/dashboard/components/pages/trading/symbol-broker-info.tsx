"use client";

import { useEffect, useMemo, useState } from "react";
import { appLocale } from "@/lib/i18n/locale";
import { type BrokerItem, useBrokerCatalog } from "@/lib/markets/broker-catalog";
import { relayUrl } from "@/lib/markets/site-url";

/**
 * "Na corretora": what the MT5 broker says about this symbol (spread,
 * swaps, margins, lots, stop level, sessions…), from the scan part of the
 * CasaBrasaMT5 EA through the relay (/mt5/catalog/info).
 */

interface Info {
  s: string;
  server?: string;
  company?: string;
  desc?: string;
  isin?: string;
  basis?: string;
  sector?: string;
  industry?: string;
  country?: string;
  exchange?: string;
  b_cur?: string;
  q_cur?: string;
  m_cur?: string;
  dig?: number;
  cs?: number;
  tsize?: number;
  tval?: number;
  lmin?: number;
  lmax?: number;
  lstep?: number;
  spr?: number;
  spr_f?: boolean;
  m_init?: number;
  m_maint?: number;
  m_hedged?: number;
  smode?: string;
  slong?: number;
  sshort?: number;
  s3day?: number;
  stop?: number;
  freeze?: number;
  exec?: string;
  tmode?: string;
  cmode?: string;
  week?: string[];
}

const memo = new Map<string, Info | null>();

function useInfo(sym: string | null) {
  const [info, setInfo] = useState<Info | null | undefined>(
    sym ? memo.get(sym) : null
  );
  useEffect(() => {
    if (!sym) {
      setInfo(null);
      return;
    }
    if (memo.has(sym)) {
      setInfo(memo.get(sym));
      return;
    }
    let alive = true;
    setInfo(undefined);
    fetch(`${relayUrl()}/catalog/info?s=${encodeURIComponent(sym)}`)
      .then((r) => (r.ok ? (r.json() as Promise<Info>) : null))
      .catch(() => null)
      .then((x) => {
        memo.set(sym, x);
        if (alive) {
          setInfo(x);
        }
      });
    return () => {
      alive = false;
    };
  }, [sym]);
  return info;
}

/** The broker symbol for an app symbol ("EURUSD=X" / label "EURUSD"). */
function pick(items: BrokerItem[], symbol: string, label: string) {
  const up = label.toUpperCase();
  return (
    items.find((i) => i.appSymbol === symbol) ??
    items.find((i) => i.s.toUpperCase() === up) ??
    items.find((i) => i.ticker.toUpperCase() === up) ??
    null
  );
}

const num = (v: number | undefined, max = 5) =>
  v === undefined || v === null || !Number.isFinite(v)
    ? "—"
    : v.toLocaleString(appLocale(), { maximumFractionDigits: max });

const WORDS: Record<string, string> = {
  POINTS: "pontos",
  CURRENCY_SYMBOL: "moeda base",
  CURRENCY_MARGIN: "moeda da margem",
  CURRENCY_DEPOSIT: "moeda da conta",
  INTEREST_CURRENT: "% ao ano (preço atual)",
  INTEREST_OPEN: "% ao ano (preço de abertura)",
  REOPEN_CURRENT: "reabre (preço atual)",
  REOPEN_BID: "reabre (bid)",
  DISABLED: "sem swap",
  MARKET: "a mercado",
  INSTANT: "instantânea",
  REQUEST: "por pedido",
  EXCHANGE: "bolsa",
};
const DAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const DAY_SHORT: Record<string, string> = {
  Sun: "Dom",
  Mon: "Seg",
  Tue: "Ter",
  Wed: "Qua",
  Thu: "Qui",
  Fri: "Sex",
  Sat: "Sáb",
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b py-1.5 last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium tabular-nums">{value}</span>
    </div>
  );
}

/** "Mon 00:05-23:55", "Mon …" → one line per day. */
function Sessions({ week }: { week: string[] }) {
  const byDay = new Map<string, string[]>();
  for (const w of week) {
    const [d = "", range = ""] = w.split(" ");
    byDay.set(d, [...(byDay.get(d) ?? []), range]);
  }
  return (
    <div className="grid grid-cols-[3rem_1fr] gap-x-2 gap-y-1 text-xs tabular-nums">
      {Object.keys(DAY_SHORT).map((d) => (
        <div className="contents" key={d}>
          <span className="text-muted-foreground">{DAY_SHORT[d]}</span>
          <span>{byDay.get(d)?.join(" · ") ?? "fechado"}</span>
        </div>
      ))}
    </div>
  );
}

export function SymbolBrokerInfo({
  symbol,
  label,
}: {
  symbol: string;
  label: string;
}) {
  const catalog = useBrokerCatalog();
  const item = useMemo(
    () => (catalog ? pick(catalog.items, symbol, label) : null),
    [catalog, symbol, label]
  );
  const info = useInfo(item?.s ?? null);
  if (!item) {
    return null;
  }
  const cur = info?.q_cur || "";
  const swapUnit = info?.smode ? (WORDS[info.smode] ?? info.smode.toLowerCase()) : "";
  return (
    <section className="rounded-2xl border bg-card p-4 text-sm">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-lg">Na corretora</h3>
        <span className="text-muted-foreground text-xs">
          {item.s}
          {info?.company ? ` · ${info.company}` : ""}
        </span>
      </div>
      {info === undefined ? (
        <div className="h-40 animate-pulse rounded-xl bg-muted" />
      ) : null}
      {info === null ? (
        <p className="text-muted-foreground text-xs">
          {item.name}
          {item.isin ? ` · ISIN ${item.isin}` : ""}
          {item.sector ? ` · ${item.sector}` : ""}. Spread, swaps e margens
          aparecem quando o EA CasaBrasaMT5 (parte "Detalhes dos ativos")
          enviar o catálogo novo ao relay.
        </p>
      ) : null}
      {info ? (
        <div className="grid gap-x-6 md:grid-cols-2">
          <div>
            <Row
              label="Spread"
              value={`${num(info.spr, 0)} pts${info.spr_f ? " (flutuante)" : ""}`}
            />
            <Row
              label="Swap compra / venda"
              value={`${num(info.slong, 2)} / ${num(info.sshort, 2)}${swapUnit ? ` ${swapUnit}` : ""}`}
            />
            {info.s3day !== undefined ? (
              <Row label="Swap triplo" value={DAYS[info.s3day] ?? "—"} />
            ) : null}
            <Row
              label="Contrato"
              value={`${num(info.cs, 2)}${info.b_cur ? ` ${info.b_cur}` : ""}`}
            />
            <Row
              label="Valor do tick"
              value={`${num(info.tval, 4)} por ${num(info.tsize, 8)}`}
            />
            <Row
              label="Lote mín. / passo / máx."
              value={`${num(info.lmin, 2)} / ${num(info.lstep, 2)} / ${num(info.lmax, 0)}`}
            />
          </div>
          <div>
            <Row
              label="Margem inicial / manutenção"
              value={`${num(info.m_init, 2)} / ${num(info.m_maint, 2)}`}
            />
            <Row label="Margem hedge" value={num(info.m_hedged, 2)} />
            <Row
              label="Stop / congelamento"
              value={`${num(info.stop, 0)} / ${num(info.freeze, 0)} pts`}
            />
            <Row
              label="Execução"
              value={info.exec ? (WORDS[info.exec] ?? info.exec.toLowerCase()) : "—"}
            />
            <Row
              label="Moedas (base / lucro / margem)"
              value={[info.b_cur, cur, info.m_cur].map((c) => c || "—").join(" / ")}
            />
            {info.isin || info.sector ? (
              <Row
                label={info.isin ? "ISIN" : "Setor"}
                value={info.isin || info.sector || ""}
              />
            ) : null}
          </div>
          {info.week?.length ? (
            <div className="mt-3 md:col-span-2">
              <p className="mb-1.5 text-muted-foreground text-xs">
                Horário de negociação (hora do servidor)
              </p>
              <Sessions week={info.week} />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
