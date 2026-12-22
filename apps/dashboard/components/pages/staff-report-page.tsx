"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { Icon } from "@/lib/icons";
import {
  businessToday,
  type DayRange,
  daysIn,
  type Preset,
  rangeLabel,
  rangeOf,
  stepRange,
} from "@/lib/lightspeed/ranges";
import {
  byGroup,
  hoursText,
  isCash,
  perCover,
  perHour,
  perOrder,
  type StaffPayment,
  type StaffRow,
  type StaffTotals,
  totalOf,
} from "@/lib/lightspeed/staff-report";
import { sendPos, usePosQuery } from "@/lib/pos/store";
import { useScopePick } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { RangeBar } from "./overview-page";

/**
 * Staff report: Lightspeed "Staff performance" per employee for any day or
 * period, per bar or all bars — hours, orders, covers, sales, reductions,
 * what each one took at the till, and net sales per hour. Shared logins
 * (delivery apps, "STAFF") are listed apart and left out of the averages.
 */

const ALL = "__all__";

interface Daily {
  day: string;
  rows: {
    id: string;
    name: string;
    minutes: number;
    orders: number;
    covers: number;
    gross: number;
    net: number;
    paid: number;
  }[];
}

interface BarReport {
  company: string;
  name: string;
  currency: string;
  lastOk: number | null;
  ok: boolean;
  needsLogin: boolean;
  reportDays: number;
  rows: Row[];
  daily: Daily[];
}

type Row = StaffRow & { payments?: StaffPayment[] };

type Fmt = (cents: number) => string;

function useFmt(currency: string): Fmt {
  return useMemo(() => {
    const f = new Intl.NumberFormat(appLocale(), {
      style: "currency",
      currency,
    });
    return (cents: number) => f.format(cents / 100);
  }, [currency]);
}

export function StaffReportPage() {
  const today = businessToday();
  const [preset, setPreset] = useState<Preset>("yesterday");
  const [custom, setCustom] = useState<DayRange | null>(null);
  const range = rangeOf(preset, today, null, custom ?? undefined);
  const companies = usePosQuery(api.lsbackoffice.companies, {}) as
    | { company: string; name: string }[]
    | null
    | undefined;
  // The bar chosen at the top of the sidebar (global for the whole app)
  const [scoped, setPicked] = useScopePick(ALL);
  const list = companies ?? [];
  const picked = list.some((c) => c.company === scoped) ? scoped : ALL;
  const chosen =
    picked === ALL ? list.map((c) => c.company) : [picked].filter(Boolean);
  const data = usePosQuery(api.lsbstaff.report, {
    companies: chosen,
    from: range.from,
    to: range.to,
  }) as BarReport[] | null | undefined;
  const [shared, setShared] = useState(false);
  const fmt = useFmt(data?.[0]?.currency ?? "EUR");

  const barItems = [
    ...(list.length > 1 ? [{ value: ALL, label: "Todos os bares" }] : []),
    ...list.map((c) => ({ value: c.company, label: c.name })),
  ];
  const step = (dir: 1 | -1) => {
    setCustom(stepRange(range, dir, today));
    setPreset("custom");
  };

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-semibold text-2xl tracking-tight">
            Staff report
          </h1>
          <p className="text-muted-foreground text-sm">
            Desempenho por funcionário na Lightspeed · {rangeLabel(range)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {barItems.length ? (
            <Select
              items={barItems}
              onValueChange={(v) => setPicked(String(v))}
              value={
                picked === ALL && list.length < 2
                  ? (list[0]?.company ?? ALL)
                  : picked
              }
            >
              <SelectTrigger className="min-w-44" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {barItems.map((b) => (
                  <SelectItem key={b.value} value={b.value}>
                    {b.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Button
            disabled={!data?.length}
            onClick={() => data && downloadCsv(data, range)}
            size="sm"
            variant="outline"
          >
            <Icon className="size-4" name="IconFileDownload" />
            CSV
          </Button>
          <Button onClick={() => window.print()} size="sm" variant="outline">
            Imprimir / PDF
          </Button>
        </div>
      </div>

      <div className="print:hidden">
        <RangeBar
          onCustom={(r) => {
            setCustom(r);
            setPreset("custom");
          }}
          onPreset={(p) => {
            setPreset(p);
            setCustom(null);
          }}
          onStep={step}
          preset={preset}
          range={range}
          today={today}
        />
      </div>

      <label className="flex items-center gap-2 text-sm print:hidden">
        <input
          checked={shared}
          className="size-4"
          onChange={(e) => setShared(e.target.checked)}
          type="checkbox"
        />
        Contar logins compartilhados (Wolt, STAFF…) nos totais e médias
      </label>

      {data === undefined || companies === undefined ? (
        <p className="py-10 text-center text-muted-foreground text-sm">
          Carregando…
        </p>
      ) : null}
      {data?.length === 0 && companies !== undefined ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground text-sm">
            Nenhum bar com dados da Lightspeed para você.
          </CardContent>
        </Card>
      ) : null}
      {data && data.length > 1 ? (
        <AllBarsSummary bars={data} fmt={fmt} shared={shared} />
      ) : null}
      {(data ?? []).map((bar) => (
        <BarSection
          bar={bar}
          fmt={fmt}
          key={bar.company}
          multiDay={daysIn(range) > 1}
          shared={shared}
        />
      ))}
    </div>
  );
}

const counted = <T extends StaffRow>(rows: T[], shared: boolean) =>
  rows.filter((r) => shared || !r.generic);

function Kpis({ t, fmt }: { t: StaffTotals; fmt: Fmt }) {
  const items: [string, string][] = [
    ["Líquido", fmt(t.net)],
    ["Bruto", fmt(t.gross)],
    ["Horas", hoursText(t.minutes)],
    ["Líquido/hora", fmt(perHour(t))],
    ["Contas", String(t.orders)],
    ["Pessoas", String(t.covers)],
  ];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(([label, value]) => (
        <div className="rounded-xl border bg-card px-3 py-2" key={label}>
          <p className="text-muted-foreground text-xs">{label}</p>
          <p className="font-semibold tabular-nums">{value}</p>
        </div>
      ))}
    </div>
  );
}

function AllBarsSummary({
  bars,
  fmt,
  shared,
}: {
  bars: BarReport[];
  fmt: Fmt;
  shared: boolean;
}) {
  const totals = bars.map((b) => ({
    bar: b,
    t: totalOf(counted(b.rows, shared)),
  }));
  const all = totalOf(totals.map((x) => x.t));
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <p className="font-medium">Todos os bares</p>
        <Kpis fmt={fmt} t={all} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-muted-foreground text-xs">
              <tr>
                <th className="py-1 text-left font-normal">Bar</th>
                <th className="py-1 text-right font-normal">Horas</th>
                <th className="py-1 text-right font-normal">Contas</th>
                <th className="py-1 text-right font-normal">Líquido</th>
                <th className="py-1 text-right font-normal">Líquido/hora</th>
              </tr>
            </thead>
            <tbody>
              {totals.map(({ bar, t }) => (
                <tr className="border-t" key={bar.company}>
                  <td className="py-1.5">{bar.name}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {hoursText(t.minutes)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{t.orders}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {fmt(t.net)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {fmt(perHour(t))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function syncText(bar: BarReport) {
  if (bar.needsLogin) {
    return "Login da Lightspeed expirado: renove no Dashboard.";
  }
  if (!bar.lastOk) {
    return "";
  }
  return `Atualizado ${new Date(bar.lastOk).toLocaleString(appLocale(), {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function BarSection({
  bar,
  fmt,
  shared,
  multiDay,
}: {
  bar: BarReport;
  fmt: Fmt;
  shared: boolean;
  multiDay: boolean;
}) {
  const people = bar.rows.filter((r) => !r.generic);
  const logins = bar.rows.filter((r) => r.generic);
  const t = totalOf(counted(bar.rows, shared));
  const pay = payTotals(counted(bar.rows, shared));
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold text-xl">{bar.name}</h2>
        <span
          className={cn(
            "text-xs",
            bar.needsLogin ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {syncText(bar)}
        </span>
      </div>
      <Kpis fmt={fmt} t={t} />
      <PayStrip fmt={fmt} pay={pay} />
      <Groups fmt={fmt} rows={counted(bar.rows, shared)} />
      {bar.rows.length ? null : (
        <p className="rounded-xl border py-6 text-center text-muted-foreground text-sm">
          Sem turnos neste período.
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {people.map((r) => (
          <PersonCard
            company={bar.company}
            daily={multiDay ? bar.daily : []}
            fmt={fmt}
            key={r.id}
            r={r}
          />
        ))}
      </div>
      {logins.length ? (
        <>
          <p className="pt-2 text-muted-foreground text-sm">
            Logins compartilhados
            {shared ? "" : " · fora dos totais e médias"}
          </p>
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {logins.map((r) => (
              <PersonCard
                company={bar.company}
                daily={multiDay ? bar.daily : []}
                fmt={fmt}
                key={r.id}
                r={r}
              />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

interface PayTotals {
  cash: number;
  cashChecks: number;
  other: number;
  otherChecks: number;
  tips: number;
}

function payTotals(rows: Row[]): PayTotals {
  const t = { cash: 0, cashChecks: 0, other: 0, otherChecks: 0, tips: 0 };
  for (const r of rows) {
    for (const p of r.payments ?? []) {
      if (isCash(p)) {
        t.cash += p.total;
        t.cashChecks += p.checks;
      } else {
        t.other += p.total;
        t.otherChecks += p.checks;
      }
      t.tips += p.tips;
    }
  }
  return t;
}

function PayStrip({ pay, fmt }: { pay: PayTotals; fmt: Fmt }) {
  if (!(pay.cash || pay.other || pay.tips)) {
    return null;
  }
  const items: [string, string, string][] = [
    ["Dinheiro", fmt(pay.cash), `${pay.cashChecks} tickets`],
    ["Cartão e outros", fmt(pay.other), `${pay.otherChecks} tickets`],
    ["Gorjetas", fmt(pay.tips), ""],
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map(([label, value, sub]) => (
        <div className="rounded-xl border bg-card px-3 py-2" key={label}>
          <p className="text-muted-foreground text-xs">{label}</p>
          <p className="font-semibold tabular-nums">{value}</p>
          {sub ? (
            <p className="text-muted-foreground text-xs tabular-nums">{sub}</p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function Stat({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-muted-foreground text-xs">{label}</p>
      <p
        className={cn(
          "truncate tabular-nums",
          strong ? "font-semibold text-lg" : "font-medium"
        )}
      >
        {value}
      </p>
    </div>
  );
}

function PersonCard({
  r,
  company,
  fmt,
  daily,
}: {
  r: Row;
  company: string;
  fmt: Fmt;
  daily: Daily[];
}) {
  const [open, setOpen] = useState(false);
  const toggleShared = () =>
    sendPos(api.lsbstaff.setGeneric, {
      company,
      staffId: r.id,
      generic: !r.generic,
    }).catch(() => null);
  const payments = r.payments ?? [];
  const tips = payments.reduce((a, p) => a + p.tips, 0) || r.tips;
  const reductions: [string, number][] = [
    ["Descontos", r.discounts],
    ["Cortesias", r.comps],
    ["Anulações", r.voids],
    ["Reembolsos", r.refunds],
    ["Perdas", r.losses],
  ];
  const anyReduction = reductions.some(([, v]) => v);
  return (
    <Card className={cn("break-inside-avoid", r.generic && "opacity-70")}>
      <CardContent className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-semibold text-lg">{r.name}</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
              {r.group ? (
                <Badge className="text-[10px]" variant="secondary">
                  {r.group}
                </Badge>
              ) : null}
              <span>{hoursText(r.minutes)} de turno</span>
              {r.days > 1 ? <span>· {r.days} dias</span> : null}
            </div>
          </div>
          <div className="text-right">
            <p className="font-semibold text-xl tabular-nums">{fmt(r.net)}</p>
            <p className="text-muted-foreground text-xs tabular-nums">
              {fmt(perHour(r))}/h líquido
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 rounded-xl bg-muted/50 p-3">
          <Stat label="Contas" value={String(r.orders)} />
          <Stat label="Pessoas" value={String(r.covers)} />
          <Stat label="Bruto" value={fmt(r.gross)} />
          <Stat label="Ticket médio" value={fmt(perOrder(r))} />
          <Stat label="Por pessoa" value={fmt(perCover(r))} />
          <Stat label="IVA" value={fmt(r.taxes)} />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <p className="font-medium text-sm">Recebimentos</p>
            <p className="text-muted-foreground text-xs tabular-nums">
              total {fmt(r.paid)}
            </p>
          </div>
          {payments.length ? (
            <ul className="divide-y rounded-xl border">
              {payments.map((p) => (
                <li
                  className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                  key={p.code || p.name}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "size-2 rounded-full",
                        isCash(p) ? "bg-emerald-500" : "bg-sky-500"
                      )}
                    />
                    {p.name || p.code}
                    <span className="text-muted-foreground text-xs">
                      {p.checks} {p.checks === 1 ? "ticket" : "tickets"}
                    </span>
                  </span>
                  <span className="font-medium tabular-nums">
                    {fmt(p.total)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-xs">
              {r.paid
                ? "Detalhe por forma de pagamento ainda sincronizando."
                : "Não recebeu pagamentos."}
            </p>
          )}
          <div className="flex justify-between px-1 text-sm">
            <span className="text-muted-foreground">Gorjetas</span>
            <span className="font-medium tabular-nums">{fmt(tips)}</span>
          </div>
        </div>

        {anyReduction ? (
          <div className="flex flex-wrap gap-1.5">
            {reductions
              .filter(([, v]) => v)
              .map(([label, v]) => (
                <span
                  className="rounded-full border px-2 py-0.5 text-xs tabular-nums"
                  key={label}
                >
                  {label} {fmt(v)}
                </span>
              ))}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2 print:hidden">
          {daily.length ? (
            <button
              className="text-sm underline underline-offset-2"
              onClick={() => setOpen(!open)}
              type="button"
            >
              {open ? "Esconder dias" : "Ver dia a dia"}
            </button>
          ) : (
            <span />
          )}
          <button
            className="text-muted-foreground text-xs underline underline-offset-2"
            onClick={toggleShared}
            type="button"
          >
            {r.generic ? "Contar como pessoa" : "É um login compartilhado?"}
          </button>
        </div>
        {open ? <DailyList daily={daily} fmt={fmt} id={r.id} /> : null}
      </CardContent>
    </Card>
  );
}

function DailyList({
  daily,
  id,
  fmt,
}: {
  daily: Daily[];
  id: string;
  fmt: Fmt;
}) {
  const days = daily
    .map((d) => ({ day: d.day, r: d.rows.find((x) => x.id === id) }))
    .filter((d) => d.r)
    .reverse();
  return (
    <ul className="divide-y rounded-xl border text-sm">
      {days.map(({ day, r }) =>
        r ? (
          <li
            className="flex items-center justify-between gap-2 px-3 py-2"
            key={day}
          >
            <span>
              {new Date(`${day}T12:00:00Z`).toLocaleDateString(appLocale(), {
                weekday: "short",
                day: "2-digit",
                month: "2-digit",
              })}
              <span className="ml-2 text-muted-foreground text-xs">
                {hoursText(r.minutes)} · {r.orders} contas
              </span>
            </span>
            <span className="font-medium tabular-nums">{fmt(r.net)}</span>
          </li>
        ) : null
      )}
    </ul>
  );
}

function Groups({ rows, fmt }: { rows: StaffRow[]; fmt: Fmt }) {
  const groups = byGroup(rows);
  if (groups.length < 2) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {groups.map((g) => (
        <div className="rounded-xl border px-3 py-2 text-sm" key={g.group}>
          <p className="font-medium">
            {g.group}{" "}
            <span className="text-muted-foreground text-xs">
              · {g.people} {g.people === 1 ? "pessoa" : "pessoas"}
            </span>
          </p>
          <p className="text-muted-foreground text-xs tabular-nums">
            {hoursText(g.minutes)} · {fmt(g.net)} líquido · {fmt(perHour(g))}/h
          </p>
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------- CSV ---------------------------------- */

const CSV_QUOTE = /[",;\n]/;
const csvCell = (v: string | number) => {
  const s = String(v);
  return CSV_QUOTE.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

function downloadCsv(bars: BarReport[], range: DayRange) {
  const e = (c: number) => (c / 100).toFixed(2);
  const head = [
    "bar",
    "funcionario",
    "grupo",
    "compartilhado",
    "dias",
    "minutos",
    "contas",
    "pessoas",
    "bruto",
    "liquido",
    "iva",
    "descontos",
    "cortesias",
    "anulacoes",
    "reembolsos",
    "perdas",
    "recebeu",
    "gorjetas",
    "dinheiro",
    "tickets_dinheiro",
    "cartao_outros",
    "tickets_cartao_outros",
    "formas_pagamento",
    "liquido_hora",
  ];
  const lines = [head.join(",")];
  for (const b of bars) {
    for (const r of b.rows) {
      const pay = payTotals([r]);
      lines.push(
        [
          b.name,
          r.name,
          r.group,
          r.generic ? "sim" : "nao",
          r.days,
          r.minutes,
          r.orders,
          r.covers,
          e(r.gross),
          e(r.net),
          e(r.taxes),
          e(r.discounts),
          e(r.comps),
          e(r.voids),
          e(r.refunds),
          e(r.losses),
          e(r.paid),
          e(pay.tips || r.tips),
          e(pay.cash),
          pay.cashChecks,
          e(pay.other),
          pay.otherChecks,
          (r.payments ?? [])
            .map((p) => `${p.name} ${p.checks}x ${e(p.total)}`)
            .join(" | "),
          e(perHour(r)),
        ]
          .map(csvCell)
          .join(",")
      );
    }
  }
  const blob = new Blob([`﻿${lines.join("\n")}`], {
    type: "text/csv;charset=utf-8",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `staff-report-${range.from}_${range.to}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
