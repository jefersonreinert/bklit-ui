"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { CountryFlag } from "@/components/country-select";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Icon } from "@/lib/icons";
import { invCategoryLabel } from "@/lib/inventory/units";
import { sendPos, useCompany, usePos } from "@/lib/pos/store";
import { onScan } from "@/lib/scan/hub";
import { cn } from "@/lib/utils";
import { MediaThumb } from "../media-picker";
import { BarcodeScanner } from "../scan/barcode-scanner";
import { ItemPage } from "./item-page";
import {
  CARD,
  type InvItem,
  type InvOverview,
  Pill,
  qtyText,
  Tag,
  useMoney,
} from "./shared";
import { WineBarcodes } from "./wine-barcodes";

/**
 * The group's stock catalog with this bar's balance: search, scan to
 * find (camera or USB/Bluetooth reader), edit an item and its bottle
 * profile, and start the catalog from the POS menu.
 */

export function ItemsSection({ data }: { data: InvOverview }) {
  const fmt = useMoney();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<InvItem | "new" | null>(null);
  const [newCode, setNewCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [barcodes, setBarcodes] = useState(false);

  const openCode = useCallback(
    (code: string) => {
      const hit = data.items.find((i) => i.barcodes.includes(code));
      if (hit) {
        setEditing(hit);
      } else {
        setNewCode(code);
        setEditing("new");
      }
    },
    [data.items]
  );

  // USB/Bluetooth readers type the code anywhere on the page
  useEffect(
    () =>
      onScan((e) => {
        if (e.source === "hid" && !editing) {
          openCode(e.code);
        }
      }),
    [openCode, editing]
  );

  const cats = useMemo(
    () => [...new Set(data.items.map((i) => i.category))].sort(),
    [data.items]
  );
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.items
      .filter((i) => i.active !== archived)
      .filter((i) => !cat || i.category === cat)
      .filter(
        (i) =>
          !s ||
          i.name.toLowerCase().includes(s) ||
          i.barcodes.some((b) => b.includes(s)) ||
          (i.sku ?? "").toLowerCase().includes(s)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data.items, q, cat, archived]);

  const value = data.items.reduce(
    (s, i) => s + (i.avgCost ?? 0) * Math.max(0, i.qty),
    0
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className={CARD}>
          <p className="text-muted-foreground text-xs">Itens ativos</p>
          <p className="mt-1 font-semibold text-xl tabular-nums">
            {data.items.filter((i) => i.active).length}
          </p>
        </div>
        {data.seeCosts ? (
          <div className={CARD}>
            <p className="text-muted-foreground text-xs">Valor em estoque</p>
            <p className="mt-1 font-semibold text-xl tabular-nums">
              {fmt(value)}
            </p>
          </div>
        ) : null}
        <div className={CARD}>
          <p className="text-muted-foreground text-xs">Sem perfil de garrafa</p>
          <p className="mt-1 font-semibold text-xl tabular-nums">
            {
              data.items.filter((i) => i.active && i.unit !== "un" && !i.emptyG)
                .length
            }
          </p>
        </div>
        <div className={CARD}>
          <p className="text-muted-foreground text-xs">Abaixo do mínimo</p>
          <p className="mt-1 font-semibold text-destructive text-xl tabular-nums">
            {
              data.items.filter(
                (i) => i.active && i.min !== undefined && i.qty < i.min
              ).length
            }
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          className="min-w-0 flex-1"
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar nome, código ou SKU…"
          value={q}
        />
        <Button onClick={() => setScanning(true)} variant="outline">
          <Icon className="size-4" name="IconBarcode" />
          Escanear
        </Button>
        <Button onClick={() => setEditing("new")}>
          <Icon className="size-4" name="IconPlusLarge" />
          Novo item
        </Button>
        <Button onClick={() => setImporting(true)} variant="outline">
          Importar do POS
        </Button>
        <Button onClick={() => setBarcodes(true)} variant="outline">
          Códigos das máquinas
        </Button>
      </div>

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
        <Pill active={!cat} onClick={() => setCat("")}>
          Todas
        </Pill>
        {cats.map((c) => (
          <Pill active={cat === c} key={c} onClick={() => setCat(c)}>
            {invCategoryLabel(c)}
          </Pill>
        ))}
        <Pill active={archived} onClick={() => setArchived((v) => !v)}>
          Arquivados
        </Pill>
      </div>

      {list.length ? (
        <ul className="divide-y rounded-2xl border bg-card">
          {list.map((i) => (
            <li key={i._id}>
              <button
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/40"
                onClick={() => setEditing(i)}
                type="button"
              >
                <MediaThumb className="size-11" image={i.image} logo={i.logo} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 font-medium text-sm">
                    <CountryFlag size={14} value={i.country} />
                    <span className="truncate">{i.name}</span>
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Tag tone="muted">{invCategoryLabel(i.category)}</Tag>
                    {i.unit !== "un" && !i.emptyG ? (
                      <Tag tone="warn">sem perfil</Tag>
                    ) : null}
                    {i.emptyEst ? (
                      <Tag tone="muted">vazia estimada</Tag>
                    ) : null}
                    {i.min !== undefined && i.qty < i.min ? (
                      <Tag tone="warn">abaixo do mínimo</Tag>
                    ) : null}
                    {i.barcodes.length ? null : (
                      <Tag tone="muted">sem código</Tag>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p
                    className={cn(
                      "font-medium text-sm tabular-nums",
                      i.qty < 0 && "text-destructive"
                    )}
                  >
                    {qtyText(i.qty, i)}
                  </p>
                  {i.avgCost !== null && i.qty > 0 ? (
                    <p className="text-muted-foreground text-xs tabular-nums">
                      {fmt(i.qty * i.avgCost)}
                    </p>
                  ) : null}
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className={cn(CARD, "text-center text-muted-foreground text-sm")}>
          {data.items.length
            ? "Nenhum item com esse filtro."
            : "Nenhum item ainda. Importe do POS, escaneie um código ou crie o primeiro item."}
        </div>
      )}

      <BarcodeScanner
        onClose={() => setScanning(false)}
        onCode={(r) => {
          setScanning(false);
          openCode(r.code);
        }}
        open={scanning}
        title="Escanear item"
      />
      {editing ? (
        <ItemPage
          code={editing === "new" ? newCode : ""}
          item={
            editing === "new"
              ? null
              : // The live row: balance and picture change while it is open
                (data.items.find((i) => i._id === editing._id) ?? editing)
          }
          onClose={() => {
            setEditing(null);
            setNewCode("");
          }}
          seeCosts={data.seeCosts}
        />
      ) : null}
      {importing ? (
        <ImportFromPos data={data} onClose={() => setImporting(false)} />
      ) : null}
      {barcodes ? <WineBarcodes onClose={() => setBarcodes(false)} /> : null}
    </div>
  );
}

/** Picks POS products to become stock items (wines as bottles in ml). */
function ImportFromPos({
  data,
  onClose,
}: {
  data: InvOverview;
  onClose: () => void;
}) {
  const company = useCompany();
  const { products } = usePos();
  const names = useMemo(
    () => new Set(data.items.map((i) => i.name.toLowerCase())),
    [data.items]
  );
  const candidates = useMemo(
    () =>
      products
        .filter((p) => !names.has(p.name.trim().toLowerCase()))
        .sort(
          (a, b) =>
            a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
        ),
    [products, names]
  );
  const [picked, setPicked] = useState<Set<string>>(
    () =>
      new Set(
        candidates
          .filter((p) => p.wine || p.unit === "garrafa" || p.trackStock)
          .map((p) => p.id)
      )
  );
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const shown = candidates.filter((p) =>
    `${p.name} ${p.category}`.toLowerCase().includes(q.trim().toLowerCase())
  );
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  const run = async () => {
    setBusy(true);
    const n = await sendPos(api.inv.importFromPos, {
      company,
      productIds: [...picked],
    });
    setBusy(false);
    if (n !== undefined) {
      setDone(n);
    }
  };
  return (
    <FullPage
      footer={
        done === null ? (
          <Button
            className="w-full"
            disabled={busy || !picked.size}
            onClick={run}
          >
            Criar {picked.size} itens de estoque
          </Button>
        ) : (
          <Button className="w-full" onClick={onClose}>
            Pronto
          </Button>
        )
      }
      onClose={onClose}
      open
      subtitle="Vinhos viram a garrafa em ml; o resto vira unidade. Ajuste depois o conteúdo e o perfil de cada garrafa."
      title="Importar itens do POS"
    >
      <div className="mx-auto max-w-xl space-y-3 p-4">
        {done !== null ? (
          <p className={cn(CARD, "text-sm")}>
            {done} itens criados. Agora complete o conteúdo, o código de barras
            e o perfil de cada garrafa.
          </p>
        ) : (
          <>
            <Input
              onChange={(e) => setQ(e.target.value)}
              placeholder="Filtrar…"
              value={q}
            />
            <div className="flex gap-2 text-sm">
              <button
                className="underline"
                onClick={() => setPicked(new Set(shown.map((p) => p.id)))}
                type="button"
              >
                Marcar todos
              </button>
              <button
                className="underline"
                onClick={() => setPicked(new Set())}
                type="button"
              >
                Desmarcar
              </button>
            </div>
            <ul className="divide-y rounded-2xl border bg-card">
              {shown.map((p) => (
                <li key={p.id}>
                  <label className="flex items-center gap-3 px-4 py-2.5">
                    <input
                      checked={picked.has(p.id)}
                      onChange={() => toggle(p.id)}
                      type="checkbox"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{p.name}</span>
                      <span className="block text-muted-foreground text-xs">
                        {p.category}
                      </span>
                    </span>
                    {p.wine ? (
                      <Tag tone="muted">{p.wine.bottleMl} ml</Tag>
                    ) : null}
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </FullPage>
  );
}

export type ItemId = Id<"invItems">;
