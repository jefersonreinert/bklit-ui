"use client";

import { Fragment, useMemo, useState } from "react";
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
  perCover,
  perHour,
  perOrder,
  type StaffRow,
  type StaffTotals,
  totalOf,
} from "@/lib/lightspeed/staff-report";
import { sendPos, usePosQuery } from "@/lib/pos/store";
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
  rows: StaffRow[];
  daily: Daily[];
}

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
  const [picked, setPicked] = useState<string>(ALL);
  const list = companies ?? [];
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

const counted = (rows: StaffRow[], shared: boolean) =>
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
  return (
    <Card className="break-inside-avoid">
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-lg">{bar.name}</h2>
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
        {bar.rows.length ? (
          <StaffTable
            company={bar.company}
            daily={multiDay ? bar.daily : []}
            fmt={fmt}
            logins={logins}
            people={people}
            shared={shared}
          />
        ) : (
          <p className="py-6 text-center text-muted-foreground text-sm">
            Sem turnos neste período.
          </p>
        )}
        <Groups fmt={fmt} rows={counted(bar.rows, shared)} />
      </CardContent>
    </Card>
  );
}

const COLS: { label: string; title?: string }[] = [
  { label: "Horas" },
  { label: "Contas" },
  { label: "Pessoas", title: "Covers" },
  { label: "Bruto" },
  { label: "Líquido", title: "Sem IVA, descontos e cortesias" },
  { label: "Descontos" },
  { label: "Cortesias" },
  { label: "Anulações" },
  { label: "Recebeu", title: "O que cobrou no caixa" },
  { label: "Ticket", title: "Bruto por conta" },
  { label: "Por pessoa", title: "Bruto por cover" },
  { label: "Líq./hora", title: "Líquido por hora trabalhada" },
];

function cells(t: StaffTotals, fmt: Fmt): string[] {
  return [
    hoursText(t.minutes),
    String(t.orders),
    String(t.covers),
    fmt(t.gross),
    fmt(t.net),
    fmt(t.discounts),
    fmt(t.comps),
    fmt(t.voids),
    fmt(t.paid),
    fmt(perOrder(t)),
    fmt(perCover(t)),
    fmt(perHour(t)),
  ];
}

function StaffTable({
  company,
  people,
  logins,
  daily,
  fmt,
  shared,
}: {
  company: string;
  people: StaffRow[];
  logins: StaffRow[];
  daily: Daily[];
  fmt: Fmt;
  shared: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const total = totalOf(shared ? [...people, ...logins] : people);
  const row = (r: StaffRow) => (
    <Fragment key={r.id}>
      <PersonRow
        company={company}
        expandable={daily.length > 0}
        fmt={fmt}
        onToggle={() => setOpen(open === r.id ? null : r.id)}
        open={open === r.id}
        r={r}
      />
      {open === r.id ? <DailyRows daily={daily} fmt={fmt} id={r.id} /> : null}
    </Fragment>
  );
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full min-w-[1080px] text-sm">
        <thead className="text-muted-foreground text-xs">
          <tr>
            <th className="sticky left-0 bg-card py-1 pr-2 text-left font-normal">
              Funcionário
            </th>
            {COLS.map((c) => (
              <th
                className="py-1 text-right font-normal"
                key={c.label}
                title={c.title}
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map(row)}
          {logins.length ? (
            <tr>
              <td
                className="pt-3 pb-1 text-muted-foreground text-xs"
                colSpan={13}
              >
                Logins compartilhados
                {shared ? "" : " (fora dos totais e médias)"}
              </td>
            </tr>
          ) : null}
          {logins.map(row)}
          <tr className="border-t-2 font-semibold">
            <td className="sticky left-0 bg-card py-1.5 pr-2">Total</td>
            {cells(total, fmt).map((c, i) => (
              <td
                className="py-1.5 text-right tabular-nums"
                key={COLS[i]?.label}
              >
                {c}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function PersonRow({
  r,
  company,
  fmt,
  open,
  expandable,
  onToggle,
}: {
  r: StaffRow;
  company: string;
  fmt: Fmt;
  open: boolean;
  expandable: boolean;
  onToggle: () => void;
}) {
  const toggleShared = () =>
    sendPos(api.lsbstaff.setGeneric, {
      company,
      staffId: r.id,
      generic: !r.generic,
    }).catch(() => null);
  return (
    <tr className={cn("border-t", r.generic && "text-muted-foreground")}>
      <td className="sticky left-0 bg-card py-1.5 pr-2">
        <div className="flex items-center gap-1.5">
          {expandable ? (
            <button
              aria-label={open ? "Fechar dias" : "Ver dias"}
              className="w-4 text-muted-foreground"
              onClick={onToggle}
              type="button"
            >
              {open ? "▾" : "▸"}
            </button>
          ) : null}
          <span className="font-medium">{r.name}</span>
          {r.group ? (
            <Badge className="text-[10px]" variant="secondary">
              {r.group}
            </Badge>
          ) : null}
          <button
            className="ml-1 text-[11px] text-muted-foreground underline underline-offset-2 print:hidden"
            onClick={toggleShared}
            title={
              r.generic
                ? "Contar como pessoa"
                : "Marcar como login compartilhado"
            }
            type="button"
          >
            {r.generic ? "é pessoa" : "compartilhado?"}
          </button>
        </div>
      </td>
      {cells(r, fmt).map((c, i) => (
        <td className="py-1.5 text-right tabular-nums" key={COLS[i]?.label}>
          {c}
        </td>
      ))}
    </tr>
  );
}

function DailyRows({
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
    .filter((d) => d.r);
  return (
    <>
      {days.map(({ day, r }) =>
        r ? (
          <tr className="bg-muted/40 text-xs" key={day}>
            <td className="sticky left-0 bg-muted/40 py-1 pr-2 pl-6">
              {new Date(`${day}T12:00:00Z`).toLocaleDateString(appLocale(), {
                weekday: "short",
                day: "2-digit",
                month: "2-digit",
              })}
            </td>
            <td className="py-1 text-right tabular-nums">
              {hoursText(r.minutes)}
            </td>
            <td className="py-1 text-right tabular-nums">{r.orders}</td>
            <td className="py-1 text-right tabular-nums">{r.covers}</td>
            <td className="py-1 text-right tabular-nums">{fmt(r.gross)}</td>
            <td className="py-1 text-right tabular-nums">{fmt(r.net)}</td>
            <td colSpan={3} />
            <td className="py-1 text-right tabular-nums">{fmt(r.paid)}</td>
            <td colSpan={2} />
            <td className="py-1 text-right tabular-nums">
              {fmt(perHour({ net: r.net, minutes: r.minutes }))}
            </td>
          </tr>
        ) : null
      )}
    </>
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
    "liquido_hora",
  ];
  const lines = [head.join(",")];
  for (const b of bars) {
    for (const r of b.rows) {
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
          e(r.tips),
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
