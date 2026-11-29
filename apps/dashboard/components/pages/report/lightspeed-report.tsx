"use client";

import { appLocale } from "@/lib/i18n/locale";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import {
  type DayRange,
  daysIn,
  rangeLabel,
  weekdayName,
} from "@/lib/lightspeed/ranges";
import { usePosQuery } from "@/lib/pos/store";
import type { Product } from "../overview-products";

/**
 * /relatorio?company=…&from=…&to=… — printable sales report of a date range
 * from the Lightspeed Backoffice data (A4, print or save as PDF), with the
 * products and daily rows as CSV. Opened by "Gerar relatório" on the
 * Dashboard; needs the same login (reports permission).
 */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const BRAND_LOGOS = new Set(["vinomad", "the-brew", "ribs-house"]);

type Row = Record<string, unknown>;
const KEYS = [
  "gross",
  "grossWithCovers",
  "net",
  "orders",
  "covers",
  "ordersNoCovers",
  "comps",
  "discounts",
  "voids",
  "refunds",
  "losses",
  "taxes",
  "tips",
  "surcharges",
  "total",
  "paid",
] as const;
type Key = (typeof KEYS)[number];
type Day = Record<Key, number> & { day: string };
type Data = {
  sync: { location: { name?: string; currency?: string } | null };
  range: DayRange;
  coverage?: { days: number; withReports: number };
  days: Day[];
  prevDays: Day[];
  reports: Record<string, { data: unknown }>;
  config: Record<string, unknown>;
};
type Products = { products: Product[] } | null;

const n = (x: unknown) => Number(x) || 0;
const sum = (days: Day[]) =>
  Object.fromEntries(
    KEYS.map((k) => [k, days.reduce((a, d) => a + n(d[k]), 0)])
  ) as Record<Key, number>;
const pct = (a: number, b: number) =>
  b ? Math.round(((a - b) / b) * 1000) / 10 : null;

function useParams() {
  const [p, setP] = useState<{
    company: string;
    from: string;
    to: string;
  } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setP({
      company: q.get("company") ?? "",
      from: q.get("from") ?? "",
      to: q.get("to") ?? "",
    });
  }, []);
  return p;
}

function csv(rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `﻿${rows.map((r) => r.map(cell).join(",")).join("\n")}`;
}

function save(text: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" })
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function LightspeedReport() {
  const p = useParams();
  const args =
    p?.company && p.from && p.to
      ? { company: p.company, from: p.from, to: p.to }
      : null;
  const data = usePosQuery(
    api.lsbackoffice.range,
    args ?? { company: "", from: "1970-01-01", to: "1970-01-01" }
  ) as Data | null | undefined;
  const prods = usePosQuery(
    api.lsbackoffice.products,
    args ?? { company: "", from: "1970-01-01", to: "1970-01-01" }
  ) as Products | undefined;
  const currency = data?.sync.location?.currency ?? "EUR";
  const money = useMemo(() => {
    const f = new Intl.NumberFormat(appLocale(), {
      style: "currency",
      currency,
    });
    return (c: number) => f.format(c / 100);
  }, [currency]);

  if (!args) {
    return (
      <p className="p-6 text-sm">
        Abra o relatório pelo botão "Gerar relatório" do Dashboard.
      </p>
    );
  }
  if (data === undefined || prods === undefined) {
    return <p className="p-6 text-sm">Preparando o relatório…</p>;
  }
  if (data === null) {
    return (
      <p className="p-6 text-sm">
        Sem acesso aos relatórios deste bar. Entre no app e tente de novo.
      </p>
    );
  }

  const t = sum(data.days);
  const prev = sum(data.prevDays);
  const name = data.sync.location?.name ?? args.company;
  const label = rangeLabel(data.range);
  const products = [...(prods?.products ?? [])]
    .filter((x) => x.qty || x.gross)
    .sort((a, b) => b.qty - a.qty);
  const rep = (k: string) => data.reports[k]?.data;
  const file = `${args.company}-${data.range.from}_${data.range.to}`;
  const avg = (a: number, b: number) => (b ? a / b : 0);

  const productsCsv = () =>
    save(
      csv([
        [
          "Produto",
          "Grupo",
          "Quantidade",
          "Bruto",
          "Líquido",
          "IVA",
          "Desc. qtd",
          "Descontos",
          "Cortesias qtd",
          "Cortesias",
          "Perdas qtd",
          "Perdas",
          "Devoluções qtd",
          "Devoluções",
          "Ficha técnica",
        ],
        ...products.map((x) => [
          x.name,
          x.group,
          x.qty,
          (x.gross / 100).toFixed(2),
          (x.net / 100).toFixed(2),
          (x.tax / 100).toFixed(2),
          x.discQty,
          (x.disc / 100).toFixed(2),
          x.offQty,
          (x.off / 100).toFixed(2),
          x.lossQty,
          (Math.abs(x.loss) / 100).toFixed(2),
          x.retQty,
          (Math.abs(x.ret) / 100).toFixed(2),
          x.stock ?? "",
        ]),
      ]),
      `produtos-${file}.csv`
    );
  const daysCsv = () =>
    save(
      csv([
        [
          "Dia",
          "Dia da semana",
          "Pedidos",
          "Covers",
          "Bruto",
          "Líquido",
          "IVA",
          "Cortesias",
          "Descontos",
          "Anulações",
          "Média por pedido",
        ],
        ...data.days.map((d) => [
          d.day,
          weekdayName(new Date(`${d.day}T12:00:00Z`).getUTCDay()),
          d.orders,
          d.covers,
          (d.gross / 100).toFixed(2),
          (d.net / 100).toFixed(2),
          (d.taxes / 100).toFixed(2),
          (d.comps / 100).toFixed(2),
          (d.discounts / 100).toFixed(2),
          (d.voids / 100).toFixed(2),
          (avg(d.gross, d.orders) / 100).toFixed(2),
        ]),
      ]),
      `dias-${file}.csv`
    );

  const kpis: [string, string, number | null][] = [
    ["Vendas brutas", money(t.gross), pct(t.gross, prev.gross)],
    ["Vendas líquidas", money(t.net), pct(t.net, prev.net)],
    ["Pedidos", String(t.orders), pct(t.orders, prev.orders)],
    ["Covers", String(t.covers), pct(t.covers, prev.covers)],
    [
      "Média por pedido",
      money(avg(t.gross, t.orders)),
      pct(avg(t.gross, t.orders), avg(prev.gross, prev.orders)),
    ],
    [
      "Média por cover",
      money(avg(t.grossWithCovers, t.covers)),
      pct(
        avg(t.grossWithCovers, t.covers),
        avg(prev.grossWithCovers, prev.covers)
      ),
    ],
  ];

  const payments = ((rep("payments") as Row[] | undefined) ?? [])
    .filter((x) => n(x.total))
    .sort((a, b) => n(b.total) - n(a.total));
  const payTotal = payments.reduce((a, x) => a + n(x.total), 0);
  const groups = ((rep("groups") as Row[] | undefined) ?? [])
    .filter((x) => n(x.gross_sales))
    .sort((a, b) => n(b.gross_sales) - n(a.gross_sales));
  const taxes = ((rep("taxes") as Row[] | undefined) ?? []).filter((x) =>
    n(x.total)
  );
  const taxCodes = new Map(
    (
      (data.config.taxes as { id: number; code: string }[] | undefined) ?? []
    ).map((x) => [String(x.id), x.code])
  );
  const staffNames = new Map(
    (
      (data.config.staff as { id: string; name: string }[] | undefined) ?? []
    ).map((x) => [String(x.id), x.name])
  );
  const staff = ((rep("staff") as Row[] | undefined) ?? [])
    .filter((x) => n(x.gross) || n(x.orders))
    .sort((a, b) => n(b.gross) - n(a.gross));
  const reductions =
    (rep("reductions") as
      | Record<string, { items?: Row[]; total_reduction?: number }>
      | undefined) ?? {};
  const RED: [string, string][] = [
    ["comps", "Cortesias"],
    ["discounts", "Descontos"],
    ["voids", "Anulações"],
    ["refunds", "Reembolsos"],
    ["losses", "Perdas"],
  ];

  return (
    <div className="min-h-dvh bg-neutral-100 text-neutral-900 print:bg-white">
      <style>
        {
          "@page{size:A4;margin:12mm}@media print{.no-print{display:none!important}.sheet{box-shadow:none!important;margin:0!important;padding:0!important;max-width:none!important}}"
        }
      </style>
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-white/95 px-4 py-2 backdrop-blur">
        <span className="mr-auto font-medium text-sm">
          Relatório · {name} · {label}
        </span>
        <button
          className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm text-white"
          onClick={() => window.print()}
          type="button"
        >
          Imprimir / PDF
        </button>
        <button
          className="rounded-md border px-3 py-1.5 text-sm"
          onClick={productsCsv}
          type="button"
        >
          CSV produtos
        </button>
        <button
          className="rounded-md border px-3 py-1.5 text-sm"
          onClick={daysCsv}
          type="button"
        >
          CSV dias
        </button>
      </div>

      <div className="sheet mx-auto my-6 max-w-[210mm] bg-white p-[12mm] shadow-sm">
        <header className="flex items-start justify-between gap-4 border-neutral-900 border-b-2 pb-4">
          <div>
            <p className="text-neutral-500 text-xs uppercase tracking-widest">
              Relatório de vendas
            </p>
            <h1 className="font-semibold text-2xl">{name}</h1>
            <p className="text-sm">
              {label} · {daysIn(data.range)}{" "}
              {daysIn(data.range) === 1 ? "dia" : "dias"} ({data.days.length}{" "}
              com vendas)
            </p>
            <p className="text-neutral-500 text-xs">
              Gerado em {new Date().toLocaleString(appLocale())} · dados da
              Lightspeed (Backoffice) · valores com IVA salvo indicação
            </p>
          </div>
          {BRAND_LOGOS.has(args.company) ? (
            // biome-ignore lint/performance/noImgElement: printable report
            // eslint-disable-next-line @next/next/no-img-element
            <img
              alt=""
              className="h-16 w-auto"
              src={`${BASE}/brands/${args.company}.png`}
            />
          ) : null}
        </header>

        {data.coverage && data.coverage.withReports < data.coverage.days ? (
          <p className="mt-3 rounded bg-amber-50 px-3 py-2 text-amber-800 text-xs">
            O histórico de pagamentos, equipe, IVA e reduções ainda está sendo
            carregado ({data.coverage.withReports} de {data.coverage.days}{" "}
            dias). Gere o relatório de novo em alguns minutos para tê-lo
            completo.
          </p>
        ) : null}

        <section className="mt-5 grid grid-cols-3 gap-3">
          {kpis.map(([k, v, d]) => (
            <div className="rounded-lg border p-3" key={k}>
              <p className="text-neutral-500 text-xs">{k}</p>
              <p className="font-semibold text-lg tabular-nums">{v}</p>
              {d === null ? null : (
                <p
                  className={`text-xs ${d >= 0 ? "text-emerald-700" : "text-red-700"}`}
                >
                  {d >= 0 ? "+" : ""}
                  {d}% vs. período anterior
                </p>
              )}
            </div>
          ))}
        </section>

        <Section title="Resumo de vendas">
          <Table
            head={["", "Valor"]}
            rows={[
              ["Vendas brutas", money(t.gross)],
              ["Cortesias", money(-t.comps)],
              ["Descontos", money(-t.discounts)],
              ["Vendas", money(t.gross - t.comps - t.discounts)],
              ["Impostos (IVA)", money(-t.taxes)],
              ["Vendas líquidas", money(t.net)],
              ["Reembolsos", money(t.refunds)],
              ["Perdas", money(t.losses)],
              ["Anulações (voids)", money(t.voids)],
              ["Gorjetas", money(t.tips)],
              ["Taxas de serviço", money(t.surcharges)],
            ]}
          />
        </Section>

        <Section title="Vendas por dia">
          <Table
            head={["Dia", "Pedidos", "Covers", "Bruto", "Líquido", "Média"]}
            rows={data.days.map((d) => [
              `${weekdayName(new Date(`${d.day}T12:00:00Z`).getUTCDay())} ${d.day.slice(8, 10)}/${d.day.slice(5, 7)}/${d.day.slice(0, 4)}`,
              String(d.orders),
              String(d.covers),
              money(d.gross),
              money(d.net),
              money(avg(d.gross, d.orders)),
            ])}
            total={[
              "Total",
              String(t.orders),
              String(t.covers),
              money(t.gross),
              money(t.net),
              money(avg(t.gross, t.orders)),
            ]}
          />
        </Section>

        <div className="grid grid-cols-2 gap-6">
          <Section title="Pagamentos">
            <Table
              head={["Forma", "Pedidos", "Valor", "%"]}
              rows={payments.map((x) => [
                String(x.name || x.code),
                String(n(x.guest_checks)),
                money(n(x.total)),
                `${payTotal ? Math.round((n(x.total) / payTotal) * 100) : 0}%`,
              ])}
            />
          </Section>
          <Section title="Por grupo">
            <Table
              head={["Grupo", "Bruto", "Líquido"]}
              rows={groups.map((x) => [
                String(x.product_group_name || "—"),
                money(n(x.gross_sales)),
                money(n(x.net_sales)),
              ])}
            />
          </Section>
          <Section title="IVA por taxa">
            <Table
              head={["Taxa", "Pedidos", "IVA"]}
              rows={taxes.map((x) => [
                String(x.name || taxCodes.get(String(x.id)) || x.id).replace(
                  /^VAT(\d+)$/,
                  "IVA $1%"
                ),
                String(n(x.guest_checks)),
                money(n(x.total)),
              ])}
            />
          </Section>
          <Section title="Reduções">
            <Table
              head={["Tipo / motivo", "Valor"]}
              rows={RED.flatMap(([k, label]) => {
                const g = reductions[k];
                if (!n(g?.total_reduction)) {
                  return [];
                }
                return [
                  [label, money(n(g?.total_reduction))],
                  ...(g?.items ?? []).map((i) => [
                    `   ${String(i.description ?? "").trim()}${i.reference && String(i.reference).trim() !== String(i.description).trim() ? ` · ${String(i.reference).trim()}` : ""}`,
                    money(n(i.total_reduction)),
                  ]),
                ];
              })}
            />
          </Section>
        </div>

        <Section title="Equipe">
          <Table
            head={[
              "Funcionário",
              "Pedidos",
              "Vendas",
              "Média",
              "Horas",
              "Por hora",
            ]}
            rows={staff.map((x) => {
              const h = n(x.minutes) / 60;
              return [
                staffNames.get(String(x.id)) || String(x.title || x.id),
                String(n(x.orders)),
                money(n(x.gross)),
                money(avg(n(x.gross), n(x.orders))),
                h ? h.toFixed(1) : "—",
                h ? money(n(x.gross) / h) : "—",
              ];
            })}
          />
        </Section>

        <Section title={`Produtos (${products.length})`}>
          <Table
            head={[
              "Produto",
              "Grupo",
              "Qtd",
              "Bruto",
              "Líquido",
              "Cortesias",
              "Perdas",
              "Devol.",
            ]}
            rows={products.map((x) => [
              x.name,
              x.group,
              String(x.qty),
              money(x.gross),
              money(x.net),
              x.offQty ? `${x.offQty} · ${money(Math.abs(x.off))}` : "—",
              x.lossQty
                ? `${Math.abs(x.lossQty)} · ${money(Math.abs(x.loss))}`
                : "—",
              x.retQty
                ? `${Math.abs(x.retQty)} · ${money(Math.abs(x.ret))}`
                : "—",
            ])}
            small
          />
        </Section>
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6 break-inside-avoid-page">
      <h2 className="mb-2 border-b pb-1 font-semibold text-sm uppercase tracking-wide">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Table({
  head,
  rows,
  total,
  small,
}: {
  head: string[];
  rows: string[][];
  total?: string[];
  small?: boolean;
}) {
  if (!rows.length) {
    return <p className="text-neutral-500 text-xs">Sem dados neste período.</p>;
  }
  return (
    <table className={`w-full ${small ? "text-[11px]" : "text-xs"}`}>
      <thead>
        <tr className="text-neutral-500">
          {head.map((h, i) => (
            <th
              className={`py-1 font-normal ${i ? "text-right" : "text-left"}`}
              key={h || i}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, k) => (
          <tr
            className="break-inside-avoid border-neutral-200 border-t"
            key={`${r[0]}-${k}`}
          >
            {r.map((c, i) => (
              <td
                className={`py-1 ${i ? "text-right tabular-nums" : "whitespace-pre"}`}
                key={`${i}-${c}`}
              >
                {c}
              </td>
            ))}
          </tr>
        ))}
        {total ? (
          <tr className="border-neutral-900 border-t-2 font-semibold">
            {total.map((c, i) => (
              <td
                className={`py-1 ${i ? "text-right tabular-nums" : ""}`}
                key={`t-${i}-${c}`}
              >
                {c}
              </td>
            ))}
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}
