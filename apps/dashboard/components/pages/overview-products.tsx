"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";

/**
 * Dashboard → Vendas por produto: what each product sold in the period, as
 * in the Backoffice Products report / Product mix (lsbProductDays), and
 * whether it takes stock out (has a technical sheet). Money in cents.
 */

export type Product = {
  id: string;
  name: string;
  group: string;
  days: number;
  qty: number;
  gross: number;
  net: number;
  tax: number;
  discQty: number;
  disc: number;
  offQty: number;
  off: number;
  lossQty: number;
  loss: number;
  retQty: number;
  ret: number;
  cost: number;
  stock: string | null;
};
type Data = {
  range: { from: string; to: string };
  closedDays: number;
  openDays: number;
  products: Product[];
};

type Sort = "qty" | "gross" | "name";

const qtyText = (n: number) =>
  Number.isInteger(n)
    ? String(n)
    : n.toLocaleString(appLocale(), { maximumFractionDigits: 2 });

export function ProductSales({
  company,
  from,
  to,
  fmt,
}: {
  company: string;
  from: string;
  to: string;
  fmt: (cents: number) => string;
}) {
  const data = usePosQuery(api.lsbackoffice.products, { company, from, to }) as
    | Data
    | null
    | undefined;
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [sort, setSort] = useState<Sort>("qty");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [all, setAll] = useState(false);

  const groups = useMemo(
    () =>
      [
        ...new Set((data?.products ?? []).map((p) => p.group).filter(Boolean)),
      ].sort(),
    [data]
  );
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.products ?? [])
      .filter((p) => p.qty || p.gross)
      .filter((p) => !needle || p.name.toLowerCase().includes(needle))
      .filter((p) => !group || p.group === group)
      .filter((p) => !onlyMissing || !p.stock)
      .sort((a, b) =>
        sort === "name"
          ? a.name.localeCompare(b.name)
          : sort === "gross"
            ? b.gross - a.gross
            : b.qty - a.qty
      );
  }, [data, q, group, sort, onlyMissing]);

  if (data === undefined) {
    return <p className="text-muted-foreground text-sm">Carregando…</p>;
  }
  if (!data?.products.length) {
    return (
      <p className="py-6 text-center text-muted-foreground text-sm">
        Sem vendas de produtos neste período.
      </p>
    );
  }
  const withStock = data.products.filter((p) => p.qty > 0 && p.stock).length;
  const sold = data.products.filter((p) => p.qty > 0).length;
  const shown = all ? rows : rows.slice(0, 25);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="h-8 w-full sm:w-56"
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar produto"
          value={q}
        />
        <SelectField
          className="h-8 rounded-md border bg-background px-2 text-sm"
          onChange={(e) => setGroup(e.target.value)}
          value={group}
        >
          <option value="">Todos os grupos</option>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </SelectField>
        <SelectField
          className="h-8 rounded-md border bg-background px-2 text-sm"
          onChange={(e) => setSort(e.target.value as Sort)}
          value={sort}
        >
          <option value="qty">Mais vendidos</option>
          <option value="gross">Maior valor</option>
          <option value="name">A–Z</option>
        </SelectField>
        <label className="flex items-center gap-1.5 text-sm">
          <input
            checked={onlyMissing}
            onChange={(e) => setOnlyMissing(e.target.checked)}
            type="checkbox"
          />
          Só sem ficha
        </label>
      </div>
      <p className="text-muted-foreground text-xs">
        {withStock} de {sold} produtos vendidos já baixam do estoque pela ficha
        técnica.
        {data.openDays
          ? " O dia em aberto só baixa o estoque quando fecha na Lightspeed."
          : ""}{" "}
        Ligue os que faltam em Gestão → Vendas.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-muted-foreground text-xs">
            <tr>
              <th className="py-1 text-left font-normal">Produto</th>
              <th className="py-1 text-right font-normal">Qtd</th>
              <th className="py-1 text-right font-normal">Bruto</th>
              <th className="py-1 text-right font-normal">Líquido</th>
              <th
                className="py-1 text-right font-normal"
                title="Quantidade com desconto · valor do desconto"
              >
                Descontos
              </th>
              <th
                className="py-1 text-right font-normal"
                title="Cortesias (offered)"
              >
                Cortesias
              </th>
              <th className="py-1 text-right font-normal">Perdas</th>
              <th className="py-1 text-right font-normal">Devoluções</th>
              <th className="py-1 pl-3 text-left font-normal">Estoque</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr className="border-t align-top" key={p.id}>
                <td className="py-1.5 pr-2">
                  <span className="block">{p.name}</span>
                  <span className="text-muted-foreground text-xs">
                    {p.group}
                  </span>
                </td>
                <td className="py-1.5 text-right font-medium tabular-nums">
                  {qtyText(p.qty)}
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {fmt(p.gross)}
                </td>
                <td className="py-1.5 text-right tabular-nums">{fmt(p.net)}</td>
                <Pair amount={p.disc} fmt={fmt} qty={p.discQty} />
                <Pair amount={p.off} fmt={fmt} qty={p.offQty} />
                <Pair amount={p.loss} fmt={fmt} qty={p.lossQty} />
                <Pair amount={p.ret} fmt={fmt} qty={p.retQty} />
                <td className="py-1.5 pl-3">
                  {p.stock ? (
                    <span
                      className="text-success text-xs"
                      title={`Ficha: ${p.stock}`}
                    >
                      ✓ {p.stock}
                    </span>
                  ) : (
                    <span className="text-amber-600 text-xs">sem ficha</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 25 ? (
        <button
          className="self-start text-muted-foreground text-sm underline-offset-2 hover:underline"
          onClick={() => setAll((a) => !a)}
          type="button"
        >
          {all ? "Mostrar menos" : `Ver todos os ${rows.length} produtos`}
        </button>
      ) : null}
    </div>
  );
}

function Pair({
  qty,
  amount,
  fmt,
}: {
  qty: number;
  amount: number;
  fmt: (c: number) => string;
}) {
  if (!(qty || amount)) {
    return (
      <td className="py-1.5 text-right text-muted-foreground tabular-nums">
        —
      </td>
    );
  }
  return (
    <td className={cn("py-1.5 text-right tabular-nums")}>
      {qtyText(Math.abs(qty))}
      <span className="block text-muted-foreground text-xs">
        {fmt(Math.abs(amount))}
      </span>
    </td>
  );
}
