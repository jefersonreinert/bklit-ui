"use client";

import { useMemo, useState } from "react";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  type Cell,
  downloadCsv,
  downloadPdf,
  downloadXlsx,
  type ExportTable,
} from "@/lib/export/table-export";
import { tx } from "@/lib/i18n";
import { appLocale } from "@/lib/i18n/locale";
import { Icon } from "@/lib/icons";
import {
  buildCountRows,
  type CountRow,
  type CountSort,
  sortCountRows,
} from "@/lib/inventory/count-table";
import { invCategoryLabel as categoryPt } from "@/lib/inventory/units";
import { usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import {
  dateText,
  type InvItem,
  type InvOverview,
  num,
  Pill,
  qtyText,
  useMoney,
} from "./shared";

/**
 * The whole stock count as a data table: every item, what was counted
 * in each area, the total and its value; search, sort, and export to
 * CSV, Excel or PDF. Read-only.
 */

/** Category name in the language on screen. */
const invCategoryLabel = (c: string) => tx(categoryPt(c));

const SLUG = /[^a-z0-9]+/g;
const EDGES = /^-|-$/g;

export function CountTable({
  countId,
  data,
  onClose,
}: {
  countId: Id<"invCounts">;
  data: InvOverview;
  onClose: () => void;
}) {
  const detail = usePosQuery(api.inv.countDetail, { countId });
  const fmt = useMoney();
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<CountSort>("name");
  const [desc, setDesc] = useState(false);
  const [busy, setBusy] = useState("");

  const isOpen = detail?.count.status === "open";
  const itemOf = useMemo(
    () => new Map(data.items.map((i) => [i._id as string, i])),
    [data.items]
  );
  const rows = useMemo(() => {
    if (!detail) {
      return [];
    }
    const built = buildCountRows(
      data.items,
      data.areas,
      detail.lines,
      all && isOpen
    );
    const s = q.trim().toLowerCase();
    const hit = s
      ? built.filter(
          (r) =>
            r.name.toLowerCase().includes(s) ||
            invCategoryLabel(r.category).toLowerCase().includes(s) ||
            r.areas.some((a) => a.area.toLowerCase().includes(s))
        )
      : built;
    return sortCountRows(hit, sort, desc, invCategoryLabel);
  }, [detail, data, all, isOpen, q, sort, desc]);

  if (!detail) {
    return (
      <FullPage onClose={onClose} open title="Tabela da contagem">
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      </FullPage>
    );
  }
  const count = detail.count;
  const counted = rows.filter((r) => r.counted);
  // No value column while no item has a cost yet (it would be all zeros)
  const showValue = data.seeCosts && rows.some((r) => (r.value ?? 0) > 0);
  const totalValue = showValue
    ? rows.reduce((s, r) => s + (r.value ?? 0), 0)
    : null;
  const totalBottles = rows.reduce((s, r) => s + (r.containers ?? 0), 0);

  const qtyOf = (r: CountRow) => {
    const item = itemOf.get(r.itemId);
    return item ? qtyText(r.qty, item) : num(r.qty);
  };
  const run = async (kind: string, fn: (t: ExportTable) => unknown) => {
    setBusy(kind);
    try {
      await fn(exportOf({ rows, isOpen, showValue, count, qtyOf, fmt }));
    } finally {
      setBusy("");
    }
  };
  const sortBy = (s: CountSort) => {
    if (s === sort) {
      setDesc(!desc);
    } else {
      setSort(s);
      setDesc(s === "qty" || s === "value");
    }
  };
  const summary = `${tx("{n} itens", { n: counted.length })} · ${tx("{n} garrafas", { n: num(totalBottles) })}${totalValue === null ? "" : ` · ${fmt(totalValue)}`}`;

  return (
    <FullPage
      bodyClassName="space-y-3"
      footer={
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["CSV", downloadCsv],
              ["Excel", downloadXlsx],
              ["PDF", downloadPdf],
            ] as const
          ).map(([k, fn]) => (
            <Button
              disabled={Boolean(busy) || !rows.length}
              key={k}
              onClick={() => run(k, fn)}
              variant={k === "Excel" ? "default" : "outline"}
            >
              <Icon className="size-4" name="IconFileDownload" />
              {busy === k ? "Gerando…" : k}
            </Button>
          ))}
        </div>
      }
      onClose={onClose}
      open
      subtitle={`${isOpen ? tx("Em andamento") : tx("Fechada")} · ${summary}`}
      title={`${tx("Tabela")} · ${countName(count.name)}`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          className="h-10 sm:max-w-xs"
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar item, categoria ou área…"
          type="search"
          value={q}
        />
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
          {isOpen ? (
            <>
              <Pill active={!all} onClick={() => setAll(false)}>
                Só contados
              </Pill>
              <Pill active={all} onClick={() => setAll(true)}>
                Todos os itens
              </Pill>
            </>
          ) : null}
          <span className="mx-1 h-5 w-px shrink-0 self-center bg-border sm:hidden" />
          {(
            [
              ["name", "A–Z"],
              ["category", "Categoria"],
              ["qty", "Quantidade"],
              ...(showValue ? [["value", "Valor"]] : []),
            ] as [CountSort, string][]
          ).map(([k, label]) => (
            <Pill active={sort === k} key={k} onClick={() => sortBy(k)}>
              <span className="sm:hidden">
                {label} {sortArrow(sort === k, desc)}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </Pill>
          ))}
        </div>
      </div>

      {rows.length ? null : (
        <p className="rounded-2xl border bg-card py-10 text-center text-muted-foreground text-sm">
          {q ? "Nada encontrado." : "Nenhum item contado ainda."}
        </p>
      )}

      {/* Phone: one line per item, quantity on the right */}
      {rows.length ? (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card sm:hidden">
          {rows.map((r) => (
            <li
              className={cn(
                "flex items-start justify-between gap-3 px-3 py-2.5",
                !r.counted && "text-muted-foreground"
              )}
              key={r.itemId}
            >
              <div className="min-w-0">
                <p className="font-medium text-sm leading-snug">{r.name}</p>
                <p className="text-muted-foreground text-xs">
                  {[
                    invCategoryLabel(r.category),
                    areasText(r, itemOf.get(r.itemId)),
                  ]
                    .filter((x) => x && x !== "—")
                    .join(" · ")}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="font-semibold text-sm tabular-nums">
                  {r.counted ? qtyOf(r) : tx("não contado")}
                </p>
                <p className="text-muted-foreground text-xs tabular-nums">
                  {[detailText(r), r.value && showValue ? fmt(r.value) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            </li>
          ))}
          <li className="flex justify-between gap-3 bg-muted/40 px-3 py-2.5 font-medium text-sm">
            <span>Total</span>
            <span className="tabular-nums">{summary}</span>
          </li>
        </ul>
      ) : null}

      {/* Tablet / computer: the table */}
      {rows.length ? (
        <div className="hidden overflow-x-auto rounded-2xl border bg-card sm:block">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-muted-foreground text-xs">
              <tr>
                <Th
                  active={sort === "name"}
                  desc={desc}
                  onClick={() => sortBy("name")}
                >
                  Item
                </Th>
                <Th
                  active={sort === "category"}
                  desc={desc}
                  onClick={() => sortBy("category")}
                >
                  Categoria
                </Th>
                <th className="px-3 py-2 text-left font-medium">Áreas</th>
                <th className="px-3 py-2 text-right font-medium">Cheias</th>
                <th className="px-3 py-2 text-right font-medium">Abertas</th>
                <Th
                  active={sort === "qty"}
                  align="right"
                  desc={desc}
                  onClick={() => sortBy("qty")}
                >
                  Quantidade
                </Th>
                {showValue ? (
                  <Th
                    active={sort === "value"}
                    align="right"
                    desc={desc}
                    onClick={() => sortBy("value")}
                  >
                    Valor
                  </Th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr
                  className={cn(!r.counted && "text-muted-foreground")}
                  key={r.itemId}
                >
                  <td className="px-3 py-2 font-medium">
                    {r.name}
                    {r.estimated ? (
                      <span className="ml-1 font-normal text-muted-foreground text-xs">
                        (peso estimado)
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {invCategoryLabel(r.category)}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {areasText(r, itemOf.get(r.itemId))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.counted ? r.full : "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {r.counted ? r.open : "—"}
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">
                    {r.counted ? qtyOf(r) : tx("não contado")}
                  </td>
                  {showValue ? (
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.value === null ? "—" : fmt(r.value)}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t bg-muted/30 font-medium">
              <tr>
                <td className="px-3 py-2" colSpan={3}>
                  {tx("{n} itens contados", { n: counted.length })}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {rows.reduce((s, r) => s + r.full, 0)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {rows.reduce((s, r) => s + r.open, 0)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {tx("{n} garrafas", { n: num(totalBottles) })}
                </td>
                {totalValue === null ? null : (
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmt(totalValue)}
                  </td>
                )}
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}
    </FullPage>
  );
}

function exportOf({
  rows,
  isOpen,
  showValue,
  count,
  qtyOf,
  fmt,
}: {
  rows: CountRow[];
  isOpen: boolean;
  showValue: boolean;
  count: {
    company: string;
    name: string;
    closedAt?: number;
    startedAt: number;
  };
  qtyOf: (r: CountRow) => string;
  fmt: (v: number) => string;
}): ExportTable {
  const counted = rows.filter((r) => r.counted);
  const totalValue = rows.reduce((s, r) => s + (r.value ?? 0), 0);
  const totalBottles = rows.reduce((s, r) => s + (r.containers ?? 0), 0);
  const headers = [
    tx("Item"),
    tx("Categoria"),
    tx("Áreas"),
    tx("Cheias"),
    tx("Abertas"),
    tx("Quantidade"),
    tx("Garrafas"),
    tx("Total"),
    tx("Unid."),
    ...(showValue ? [tx("Valor")] : []),
  ];
  const body: Cell[][] = rows.map((r) => [
    r.name,
    invCategoryLabel(r.category),
    r.areas.map((a) => areaName(a.area)).join(", "),
    r.counted ? r.full : null,
    r.counted ? r.open : null,
    r.counted ? qtyOf(r) : tx("não contado"),
    r.containers,
    r.qty,
    r.unit,
    ...(showValue ? [r.value] : []),
  ]);
  const itemsText = tx("{n} itens contados", { n: counted.length });
  const total: Cell[] = [
    itemsText,
    "",
    "",
    rows.reduce((s, r) => s + r.full, 0),
    rows.reduce((s, r) => s + r.open, 0),
    "",
    Math.round(totalBottles * 100) / 100,
    null,
    "",
    ...(showValue ? [Math.round(totalValue * 100) / 100] : []),
  ];
  const name = countName(count.name);
  const slug = `${tx("Contagem")}-${count.company}-${name}`
    .toLowerCase()
    .normalize("NFD")
    .replace(SLUG, "-")
    .replace(EDGES, "");
  const state = isOpen ? tx("Em andamento") : tx("Fechada");
  const value = showValue ? ` · ${tx("Valor")} ${fmt(totalValue)}` : "";
  return {
    file: `${slug}-${new Date().toISOString().slice(0, 10)}`,
    locale: appLocale(),
    title: `${name} · ${count.company}`,
    subtitle: `${state} · ${dateText(count.closedAt ?? count.startedAt)} · ${itemsText} · ${tx("{n} garrafas", { n: Math.round(totalBottles).toLocaleString(appLocale()) })}${value}`,
    headers,
    rows: body,
    total,
    widths: [
      6,
      2.6,
      2,
      1.1,
      1.1,
      3.2,
      1.3,
      1.4,
      0.9,
      ...(showValue ? [1.4] : []),
    ],
  };
}

/** Areas are the bar's own names; only the fallback is a text of ours. */
const areaName = (a: string) => (a === "Sem área" ? tx("Sem área") : a);

const COUNT_N = /^Contagem (\d+)$/;

/** "Contagem 3" (the default name) in the language on screen. */
function countName(name: string) {
  const n = COUNT_N.exec(name)?.[1];
  return n ? `${tx("Contagem")} ${n}` : name;
}

function sortArrow(active: boolean, desc: boolean) {
  if (!active) {
    return "";
  }
  return desc ? "▼" : "▲";
}

function sortAria(active: boolean, desc: boolean) {
  if (!active) {
    return undefined;
  }
  return desc ? "descending" : "ascending";
}

function Th({
  children,
  active,
  desc,
  align,
  onClick,
}: {
  children: string;
  active: boolean;
  desc: boolean;
  align?: "right";
  onClick: () => void;
}) {
  return (
    <th
      aria-sort={sortAria(active, desc)}
      className={cn(
        "px-3 py-2 font-medium",
        align === "right" ? "text-right" : "text-left"
      )}
    >
      <button
        className={cn(
          "inline-flex items-center gap-1",
          active && "text-foreground"
        )}
        onClick={onClick}
        type="button"
      >
        {children}
        <span className="text-[10px]">{sortArrow(active, desc)}</span>
      </button>
    </th>
  );
}

function detailText(r: CountRow) {
  const parts = [
    r.full ? tx("{n} cheias", { n: r.full }) : "",
    r.open ? tx("{n} abertas", { n: r.open }) : "",
    r.estimated ? tx("peso estimado") : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

function areasText(r: CountRow, item: InvItem | undefined) {
  if (r.areas.length > 1 && item) {
    return r.areas.map((a) => `${a.area}: ${qtyText(a.qty, item)}`).join(" · ");
  }
  return r.areas.map((a) => areaName(a.area)).join(", ") || "—";
}
