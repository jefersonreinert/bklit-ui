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
import {
  buildCountRows,
  type CountRow,
  type CountSort,
  sortCountRows,
} from "@/lib/inventory/count-table";
import { invCategoryLabel } from "@/lib/inventory/units";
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
  const totalValue = data.seeCosts
    ? rows.reduce((s, r) => s + (r.value ?? 0), 0)
    : null;
  const totalBottles = rows.reduce((s, r) => s + (r.containers ?? 0), 0);

  const qtyOf = (r: CountRow) => {
    const item = itemOf.get(r.itemId);
    return item ? qtyText(r.qty, item) : num(r.qty);
  };
  const table = () =>
    exportOf({
      rows,
      isOpen,
      seeCosts: data.seeCosts,
      count,
      qtyOf,
      fmt,
    });
  const run = async (kind: string, fn: (t: ExportTable) => unknown) => {
    setBusy(kind);
    try {
      await fn(table());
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
              {busy === k ? "Gerando…" : k}
            </Button>
          ))}
        </div>
      }
      onClose={onClose}
      open
      subtitle={`${isOpen ? "Em andamento" : "Fechada"} · ${counted.length} itens contados${totalValue === null ? "" : ` · ${fmt(totalValue)}`}`}
      title={`Tabela · ${count.name}`}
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
        </div>
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[640px] text-sm">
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
              <Th
                active={sort === "qty"}
                align="right"
                desc={desc}
                onClick={() => sortBy("qty")}
              >
                Quantidade
              </Th>
              {isOpen ? (
                <th className="px-3 py-2 text-right font-medium">Sistema</th>
              ) : null}
              {data.seeCosts ? (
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
              <Row
                fmt={fmt}
                isOpen={isOpen}
                item={itemOf.get(r.itemId)}
                key={r.itemId}
                qty={r.counted ? qtyOf(r) : "—"}
                row={r}
                seeCosts={data.seeCosts}
              />
            ))}
          </tbody>
          {rows.length ? (
            <tfoot className="border-t bg-muted/30 font-medium">
              <tr>
                <td className="px-3 py-2" colSpan={3}>
                  {counted.length} itens contados
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {num(totalBottles)} garrafas
                </td>
                {isOpen ? <td /> : null}
                {totalValue === null ? null : (
                  <td className="px-3 py-2 text-right tabular-nums">
                    {fmt(totalValue)}
                  </td>
                )}
              </tr>
            </tfoot>
          ) : null}
        </table>
        {rows.length ? null : (
          <p className="py-10 text-center text-muted-foreground text-sm">
            {q ? "Nada encontrado." : "Nenhum item contado ainda."}
          </p>
        )}
      </div>
    </FullPage>
  );
}

function exportOf({
  rows,
  isOpen,
  seeCosts,
  count,
  qtyOf,
  fmt,
}: {
  rows: CountRow[];
  isOpen: boolean;
  seeCosts: boolean;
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
  const totalValue = seeCosts
    ? rows.reduce((s, r) => s + (r.value ?? 0), 0)
    : null;
  const totalBottles = rows.reduce((s, r) => s + (r.containers ?? 0), 0);
  const headers = [
    "Item",
    "Categoria",
    "Áreas",
    "Cheias",
    "Abertas",
    "Quantidade",
    "Total",
    "Unidade",
    "Garrafas / recipientes",
    ...(isOpen ? ["Estoque no sistema", "Diferença"] : []),
    ...(seeCosts ? ["Valor"] : []),
    "Contado por",
  ];
  const body: Cell[][] = rows.map((r) => [
    r.name,
    invCategoryLabel(r.category),
    r.areas.map((a) => a.area).join(", "),
    r.counted ? r.full : null,
    r.counted ? r.open : null,
    r.counted ? qtyOf(r) : "não contado",
    r.qty,
    r.unit,
    r.containers,
    ...(isOpen ? [r.system, Math.round((r.qty - r.system) * 1000) / 1000] : []),
    ...(seeCosts ? [r.value] : []),
    r.by.join(", "),
  ]);
  const total: Cell[] = [
    `${counted.length} itens contados`,
    "",
    "",
    rows.reduce((s, r) => s + r.full, 0),
    rows.reduce((s, r) => s + r.open, 0),
    "",
    null,
    "",
    Math.round(totalBottles * 100) / 100,
    ...(isOpen ? [null, null] : []),
    ...(seeCosts ? [Math.round((totalValue ?? 0) * 100) / 100] : []),
    "",
  ];
  const slug = `${count.company}-${count.name}`
    .toLowerCase()
    .normalize("NFD")
    .replace(SLUG, "-")
    .replace(EDGES, "");
  return {
    file: `contagem-${slug}-${new Date().toISOString().slice(0, 10)}`,
    title: `${count.name} · ${count.company}`,
    subtitle: `${isOpen ? "Aberta" : "Fechada"} ${dateText(count.closedAt ?? count.startedAt)} · ${counted.length} itens contados${totalValue === null ? "" : ` · valor ${fmt(totalValue)}`}`,
    headers,
    rows: body,
    total,
    widths: [
      5,
      2.4,
      2.6,
      1.1,
      1.1,
      3,
      1.4,
      1,
      1.6,
      ...(isOpen ? [1.5, 1.4] : []),
      ...(seeCosts ? [1.4] : []),
      2,
    ],
  };
}

function sortAria(active: boolean, desc: boolean) {
  if (!active) {
    return undefined;
  }
  return desc ? "descending" : "ascending";
}

function sortArrow(active: boolean, desc: boolean) {
  if (!active) {
    return "";
  }
  return desc ? "▼" : "▲";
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

function Row({
  row: r,
  item,
  qty,
  isOpen,
  seeCosts,
  fmt,
}: {
  row: CountRow;
  item: InvItem | undefined;
  qty: string;
  isOpen: boolean;
  seeCosts: boolean;
  fmt: (v: number) => string;
}) {
  return (
    <tr className={cn(!r.counted && "text-muted-foreground")}>
      <td className="px-3 py-2">
        <p className="font-medium">{r.name}</p>
        {r.counted ? (
          <p className="text-muted-foreground text-xs">{detailText(r)}</p>
        ) : null}
      </td>
      <td className="px-3 py-2 text-xs">{invCategoryLabel(r.category)}</td>
      <td className="px-3 py-2 text-xs">{areasText(r, item)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{qty}</td>
      {isOpen ? <SystemCell item={item} row={r} /> : null}
      {seeCosts ? (
        <td className="px-3 py-2 text-right tabular-nums">
          {r.value === null ? "—" : fmt(r.value)}
        </td>
      ) : null}
    </tr>
  );
}

function detailText(r: CountRow) {
  const parts = [
    r.full ? `${r.full} cheias` : "",
    r.open ? `${r.open} abertas` : "",
    r.estimated ? "peso estimado" : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

function areasText(r: CountRow, item: InvItem | undefined) {
  if (r.areas.length > 1 && item) {
    return r.areas.map((a) => `${a.area}: ${qtyText(a.qty, item)}`).join(" · ");
  }
  return r.areas.map((a) => a.area).join(", ") || "—";
}

function SystemCell({ row: r, item }: { row: CountRow; item?: InvItem }) {
  const diff = r.qty - r.system;
  const text = (v: number) => (item ? qtyText(v, item) : num(v));
  return (
    <td className="px-3 py-2 text-right text-xs tabular-nums">
      {text(r.system)}
      {r.counted && Math.abs(diff) > 0.001 ? (
        <span
          className={cn(
            "block",
            diff < 0 ? "text-destructive" : "text-emerald-600"
          )}
        >
          {diff > 0 ? "+" : ""}
          {text(diff)}
        </span>
      ) : null}
    </td>
  );
}
