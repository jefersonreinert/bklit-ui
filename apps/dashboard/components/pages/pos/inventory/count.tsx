"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { Icon } from "@/lib/icons";
import { addToCounted, nothingAdded } from "@/lib/inventory/count-add";
import {
  contentOfWeight,
  countedQty,
  invCategoryLabel,
} from "@/lib/inventory/units";
import { sendPos, useCompany, usePosQuery } from "@/lib/pos/store";
import { onScan } from "@/lib/scan/hub";
import { cn } from "@/lib/utils";
import { BarcodeScanner } from "../scan/barcode-scanner";
import { BarHoursStatus, ScanHistory, useBipar } from "./count-scan";
import { CountTable } from "./count-table";
import { BigStepper, ConfirmLink, Progress } from "./count-ui";
import {
  CARD,
  dateText,
  Field,
  type InvItem,
  type InvOverview,
  NumberInput,
  num,
  Pill,
  qtyText,
  Tag,
  useMoney,
} from "./shared";

/**
 * Stock take on the phone: pick the area, go shelf by shelf (or scan),
 * type the full bottles and put each open one on the scale. Each item
 * saves as it is typed, so several people can count at once. Closing
 * shows the differences first, then writes them to the ledger.
 */

type Line = Doc<"invCountLines">;

export function CountSection({ data }: { data: InvOverview }) {
  const company = useCompany();
  const fmt = useMoney();
  const list = usePosQuery(api.inv.counts, { company });
  const [busy, setBusy] = useState(false);
  const [table, setTable] = useState<Id<"invCounts"> | null>(null);
  if (list === undefined) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }
  const open = list?.find((c) => c.status === "open");
  if (open) {
    return <CountRunner countId={open._id} data={data} />;
  }
  const start = async () => {
    setBusy(true);
    await sendPos(api.inv.startCount, { company });
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <div
        className={cn(
          CARD,
          "flex flex-wrap items-center justify-between gap-3"
        )}
      >
        <div>
          <p className="font-medium">Nenhuma contagem aberta</p>
          <p className="text-muted-foreground text-sm">
            A primeira contagem vira o estoque de abertura deste bar.
          </p>
        </div>
        <Button disabled={busy || !data.items.length} onClick={start}>
          Iniciar contagem
        </Button>
      </div>
      {list?.length ? (
        <ul className="divide-y rounded-2xl border bg-card">
          {list.map((c) => (
            <li
              className="flex items-center justify-between gap-3 px-4 py-3"
              key={c._id}
            >
              <div>
                <p className="font-medium text-sm">{c.name}</p>
                <p className="text-muted-foreground text-xs">
                  {dateText(c.closedAt ?? c.startedAt)} ·{" "}
                  {c.closedBy ?? c.startedBy}
                </p>
              </div>
              <div className="flex items-center gap-3">
                {data.seeCosts && c.value !== undefined ? (
                  <div className="text-right text-sm tabular-nums">
                    <p>{fmt(c.value)}</p>
                    <p
                      className={cn(
                        "text-xs",
                        (c.diffValue ?? 0) < 0
                          ? "text-destructive"
                          : "text-muted-foreground"
                      )}
                    >
                      diferença {fmt(c.diffValue ?? 0)}
                    </p>
                  </div>
                ) : null}
                <Button
                  onClick={() => setTable(c._id)}
                  size="sm"
                  variant="outline"
                >
                  <Icon className="size-4" name="IconTable" />
                  Tabela
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {table ? (
        <CountTable
          countId={table}
          data={data}
          onClose={() => setTable(null)}
        />
      ) : null}
    </div>
  );
}

function CountRunner({
  countId,
  data,
}: {
  countId: Id<"invCounts">;
  data: InvOverview;
}) {
  const detail = usePosQuery(api.inv.countDetail, { countId });
  const [area, setArea] = useState<Id<"invAreas"> | "">(
    data.areas[0]?._id ?? ""
  );
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<InvItem | null>(null);
  const [scanning, setScanning] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  // "Bipar": each scan registers the item once (convex/invscan.ts)
  const [biparOn, setBiparOn] = useState(false);
  const [history, setHistory] = useState(false);
  const [table, setTable] = useState(false);
  const [show, setShow] = useState<Show>("todo");
  const bipar = useBipar(countId, area || undefined);

  const lines = detail?.lines ?? [];
  const byItem = useMemo(() => {
    const m = new Map<string, Line[]>();
    for (const l of lines) {
      m.set(l.itemId, [...(m.get(l.itemId) ?? []), l]);
    }
    return m;
  }, [lines]);

  const items = useMemo(() => {
    const active = data.items.filter((i) => i.active);
    const a = data.areas.find((x) => x._id === area);
    const ordered = a
      ? (a.items
          .map((id) => active.find((i) => i._id === id))
          .filter(Boolean) as InvItem[])
      : [...active].sort(
          (x, y) =>
            x.category.localeCompare(y.category) || x.name.localeCompare(y.name)
        );
    const s = q.trim().toLowerCase();
    if (!s) {
      return ordered;
    }
    // A search finds any item, also one not placed in this area yet (a
    // new item is in no area until someone adds it): this area's first
    const hits = (list: InvItem[]) =>
      list.filter((i) => i.name.toLowerCase().includes(s));
    const here = hits(ordered);
    const seen = new Set(here.map((i) => i._id));
    return [...here, ...hits(active).filter((i) => !seen.has(i._id))];
  }, [data, area, q]);
  const inArea = useMemo(
    () => new Set(data.areas.find((x) => x._id === area)?.items ?? []),
    [data, area]
  );

  const openCode = useCallback(
    (code: string) => {
      if (biparOn) {
        setMissing(null);
        bipar.scan(code).catch(() => null);
        return;
      }
      const hit = data.items.find((i) => i.barcodes.includes(code));
      if (hit) {
        setOpen(hit);
        setMissing(null);
      } else {
        setMissing(code);
      }
    },
    [data.items, biparOn, bipar.scan]
  );
  useEffect(
    () =>
      onScan((e) => {
        if (e.source === "hid" && !open) {
          openCode(e.code);
        }
      }),
    [openCode, open]
  );

  if (!detail) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }
  const lineFor = (itemId: string) =>
    lines.find((l) => l.itemId === itemId && (l.areaId ?? "") === area);
  const activeCount = data.items.filter((i) => i.active).length;
  const isCounted = (itemId: string) =>
    area === "" ? byItem.has(itemId) : Boolean(lineFor(itemId));
  // Searching finds an item whatever the filter (it may be counted already)
  const shown = items.filter(
    (i) =>
      q.trim() !== "" ||
      show === "all" ||
      (show === "done") === isCounted(i._id)
  );
  const doneHere = items.filter((i) => isCounted(i._id)).length;

  return (
    <div className="space-y-3 pb-24">
      <div className={cn(CARD, "space-y-3 p-3")}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-semibold">{detail.count.name}</p>
            <p className="truncate text-muted-foreground text-xs">
              aberta {dateText(detail.count.startedAt)} ·{" "}
              {detail.count.startedBy}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              aria-label="Tabela da contagem"
              onClick={() => setTable(true)}
              size="sm"
              variant="outline"
            >
              <Icon className="size-4" name="IconTable" />
              Tabela
            </Button>
            <Button
              disabled={!byItem.size}
              onClick={() => setReviewing(true)}
              size="sm"
            >
              Revisar e fechar
            </Button>
          </div>
        </div>
        <Progress done={byItem.size} total={activeCount} />
      </div>

      <BarHoursStatus company={detail.count.company} />

      <div className="sticky top-0 z-20 -mx-3 space-y-2 border-b bg-background/95 px-3 py-2 backdrop-blur sm:-mx-4 sm:px-4">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
          {data.areas.map((a) => (
            <Pill
              active={area === a._id}
              key={a._id}
              onClick={() => setArea(a._id)}
            >
              {a.name}
            </Pill>
          ))}
          <Pill active={area === ""} onClick={() => setArea("")}>
            {data.areas.length ? "Todas as áreas" : "Todos os itens"}
          </Pill>
        </div>
        <div className="flex gap-2">
          <Button
            aria-label="Escanear"
            className="h-11 shrink-0 px-3"
            onClick={() => setScanning(true)}
          >
            <Icon className="size-5" name="IconBarcode" />
          </Button>
          <div className="relative min-w-0 flex-1">
            <Input
              className="h-11 pr-9"
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar item…"
              type="search"
              value={q}
            />
          </div>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
          <Pill active={show === "todo"} onClick={() => setShow("todo")}>
            Faltam {items.length - doneHere}
          </Pill>
          <Pill active={show === "done"} onClick={() => setShow("done")}>
            Contados {doneHere}
          </Pill>
          <Pill active={show === "all"} onClick={() => setShow("all")}>
            Todos
          </Pill>
          <span className="mx-1 h-5 w-px shrink-0 bg-border" />
          <Pill active={biparOn} onClick={() => setBiparOn(!biparOn)}>
            {biparOn ? "Bipar ✓" : "Bipar"}
          </Pill>
          <Pill active={false} onClick={() => setHistory(true)}>
            Histórico
          </Pill>
        </div>
        {biparOn ? (
          <p className="text-muted-foreground text-xs">
            Cada código conta 1 na primeira vez; bipar de novo não soma, só se
            você confirmar.
          </p>
        ) : null}
      </div>

      {biparOn ? bipar.panel : null}
      {missing ? (
        <p className={cn(CARD, "text-sm")}>
          O código {missing} não está em nenhum item. Cadastre-o na aba Itens e
          escaneie de novo.
        </p>
      ) : null}

      {shown.length ? (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {shown.map((i) => (
            <ItemRow
              all={byItem.get(i._id) ?? []}
              areas={data.areas}
              here={area === "" ? undefined : lineFor(i._id)}
              item={i}
              key={i._id}
              onOpen={() => setOpen(i)}
              outside={area !== "" && !inArea.has(i._id)}
              wholeView={area === ""}
            />
          ))}
        </ul>
      ) : (
        <p className={cn(CARD, "text-center text-muted-foreground text-sm")}>
          {emptyText(show, items.length)}
        </p>
      )}

      <BarcodeScanner
        onClose={() => setScanning(false)}
        onCode={(r) => {
          setScanning(false);
          openCode(r.code);
        }}
        open={scanning}
        title="Escanear para contar"
      />
      {open ? (
        <CountSheet
          areaId={area || undefined}
          areaName={data.areas.find((a) => a._id === area)?.name}
          areas={data.areas}
          countId={countId}
          item={open}
          line={lineFor(open._id)}
          onClose={() => setOpen(null)}
          others={(byItem.get(open._id) ?? []).filter(
            (l) => (l.areaId ?? "") !== area
          )}
        />
      ) : null}
      {history ? (
        <ScanHistory countId={countId} onClose={() => setHistory(false)} />
      ) : null}
      {table ? (
        <CountTable
          countId={countId}
          data={data}
          onClose={() => setTable(false)}
        />
      ) : null}
      {reviewing ? (
        <Review
          countId={countId}
          data={data}
          lines={lines}
          onClose={() => setReviewing(false)}
        />
      ) : null}
    </div>
  );
}

type Show = "todo" | "done" | "all";

function emptyText(show: Show, inArea: number) {
  if (!inArea) {
    return "Nenhum item nesta área. Escolha os itens da área em Ajustes, ou conte em “Todas as áreas”.";
  }
  if (show === "todo") {
    return "Tudo contado nesta área. 🎉";
  }
  return show === "done"
    ? "Nada contado ainda nesta área."
    : "Nenhum item encontrado.";
}

type Area = InvOverview["areas"][number];

const areaName = (areas: Area[], id: string | undefined) =>
  areas.find((a) => a._id === id)?.name ?? "sem área";

/** One item of the list: tick, name, and what is counted here / elsewhere. */
function ItemRow({
  item,
  here,
  all,
  areas,
  wholeView,
  outside = false,
  onOpen,
}: {
  item: InvItem;
  here: Line | undefined;
  all: Line[];
  areas: Area[];
  wholeView: boolean;
  /** Found by a search but not on this area's list. */
  outside?: boolean;
  onOpen: () => void;
}) {
  const total = all.reduce((s, l) => s + l.qty, 0);
  const done = wholeView ? all.length > 0 : Boolean(here);
  const elsewhere = wholeView
    ? []
    : all.filter((l) => l !== here).map((l) => areaName(areas, l.areaId));
  return (
    <li>
      <button
        className="flex min-h-16 w-full items-center gap-3 px-3 py-2.5 text-left active:bg-muted/60"
        onClick={onOpen}
        type="button"
      >
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full border text-sm",
            done
              ? "border-emerald-500 bg-emerald-500 text-white"
              : "text-muted-foreground"
          )}
        >
          {done ? "✓" : ""}
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium text-[15px] leading-snug">
            {item.name}
          </p>
          <p className="truncate text-muted-foreground text-xs">
            {invCategoryLabel(item.category)}
            {elsewhere.length ? ` · também em ${elsewhere.join(", ")}` : ""}
            {outside ? " · fora da lista desta área" : ""}
          </p>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          {wholeView || here ? (
            <p className="font-semibold text-sm">
              {done ? qtyText(wholeView ? total : (here?.qty ?? 0), item) : "—"}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">Contar ›</p>
          )}
          {!wholeView && here && all.length > 1 ? (
            <p className="text-[11px] text-muted-foreground">
              total {qtyText(total, item)}
            </p>
          ) : null}
        </div>
      </button>
    </li>
  );
}

function containerWord(item: InvItem, n: number) {
  if (item.unit === "un") {
    return "un";
  }
  return n === 1 ? item.container : `${item.container}s`;
}

function fullLabel(item: InvItem, adding: boolean) {
  const what = item.unit === "un" ? "Unidades" : `${item.container}s cheias`;
  if (adding) {
    return `${what} a mais (achadas agora)`;
  }
  return item.unit === "un" ? what : `${what} e fechadas`;
}

function saveLabel(
  add: { full: number; after: number; word: (n: number) => string } | null,
  total: string
) {
  if (add) {
    return `Adicionar +${add.full} → ${add.after} ${add.word(add.after)}`;
  }
  return total ? `Salvar · ${total}` : "Salvar";
}

/** What was counted before, and the switch between adding and fixing. */
function CountedBefore({
  item,
  line,
  adding,
  onSwitch,
  onRemove,
}: {
  item: InvItem;
  line: Line;
  adding: boolean;
  onSwitch: () => void;
  onRemove: () => void;
}) {
  const open = line.weights.length;
  return (
    <div className="space-y-2 rounded-2xl bg-emerald-500/10 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-emerald-800 text-sm dark:text-emerald-300">
          Já contado
        </p>
        <p className="font-semibold text-lg tabular-nums">
          {line.full} {containerWord(item, line.full)}
          {open ? ` + ${open} aberta${open === 1 ? "" : "s"}` : ""}
        </p>
      </div>
      <p className="text-muted-foreground text-xs">
        {open || line.loose ? `${qtyText(line.qty, item)} · ` : ""}
        {line.userName} · {dateText(line.updatedAt)}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <button
          className="text-xs underline underline-offset-2"
          onClick={onSwitch}
          type="button"
        >
          {adding ? "Corrigir o total" : "Voltar a só adicionar"}
        </button>
        <ConfirmLink
          confirm="Toque de novo para apagar"
          label="Apagar a contagem deste item"
          onConfirm={onRemove}
        />
      </div>
    </div>
  );
}

/**
 * Inputs of the item sheet. Already counted: they start empty and what is
 * typed is added on top ("Adicionar"); switchMode(false) edits the whole
 * line instead ("Corrigir o total").
 */
function useCountForm(item: InvItem, line: Line | undefined) {
  const start = (add: boolean) => ({
    full: add ? 0 : (line?.full ?? 0),
    weights: add ? [] : (line?.weights ?? []),
    loose: add ? undefined : line?.loose || undefined,
  });
  const [adding, setAdding] = useState(Boolean(line));
  const first = start(Boolean(line));
  const [full, setFull] = useState(first.full);
  const [weights, setWeights] = useState<number[]>(first.weights);
  const [loose, setLoose] = useState<number | undefined>(first.loose);
  const typed = { full, weights, loose: loose ?? 0 };
  const parts = adding && line ? addToCounted(line, typed) : typed;
  let total: { qty: number; estimated: boolean } | null = null;
  try {
    total = countedQty(parts, item);
  } catch {
    total = null;
  }
  const switchMode = (add: boolean) => {
    const v = start(add);
    setAdding(add);
    setFull(v.full);
    setWeights(v.weights);
    setLoose(v.loose);
  };
  return {
    adding,
    full,
    setFull,
    weights,
    setWeights,
    loose,
    setLoose,
    typed,
    parts,
    total,
    switchMode,
  };
}

function CountSheet({
  item,
  line,
  others,
  areas,
  countId,
  areaId,
  areaName: here,
  onClose,
}: {
  item: InvItem;
  line: Line | undefined;
  /** Lines of the same item in the other areas. */
  others: Line[];
  areas: Area[];
  countId: Id<"invCounts">;
  areaId: Id<"invAreas"> | undefined;
  areaName: string | undefined;
  onClose: () => void;
}) {
  const {
    adding,
    full,
    setFull,
    weights,
    setWeights,
    loose,
    setLoose,
    typed,
    parts,
    total,
    switchMode,
  } = useCountForm(item, line);
  const [busy, setBusy] = useState(false);
  const word = (n: number) => containerWord(item, n);

  const save = async () => {
    setBusy(true);
    const r = await sendPos(api.inv.saveCountLine, {
      countId,
      itemId: item._id,
      areaId,
      full: parts.full,
      weights: parts.weights,
      loose: parts.loose,
    });
    setBusy(false);
    if (r) {
      onClose();
    }
  };
  const remove = async () => {
    await sendPos(api.inv.removeCountLine, {
      countId,
      itemId: item._id,
      areaId,
    });
    onClose();
  };

  return (
    <FullPage
      footer={
        <Button
          className="h-12 w-full text-base"
          disabled={busy || !total || (adding && nothingAdded(typed))}
          onClick={save}
        >
          {saveLabel(
            adding && line ? { full, after: parts.full, word } : null,
            total ? qtyText(total.qty, item) : ""
          )}
        </Button>
      }
      onClose={onClose}
      open
      subtitle={`${here ? `Área: ${here}` : "Sem área"} · ${invCategoryLabel(item.category)}`}
      title={item.name}
    >
      <div className="mx-auto max-w-md space-y-5 p-4">
        {line ? (
          <CountedBefore
            adding={adding}
            item={item}
            line={line}
            onRemove={remove}
            onSwitch={() => switchMode(!adding)}
          />
        ) : null}
        {others.length ? (
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-muted-foreground text-xs">
            Também contado em{" "}
            {others
              .map(
                (l) => `${areaName(areas, l.areaId)}: ${l.full} ${word(l.full)}`
              )
              .join(" · ")}
            . Aqui conta só o que está {here ? `em ${here}` : "sem área"}.
          </p>
        ) : null}

        <div className="space-y-2">
          <p className="text-center font-medium text-sm">
            {fullLabel(item, adding)}
          </p>
          <BigStepper
            autoFocus
            onChange={setFull}
            onEnter={() => {
              if (!(busy || !total || (adding && nothingAdded(typed)))) {
                save().catch(() => null);
              }
            }}
            unit={word(full)}
            value={full}
          />
        </div>

        <OpenAndLoose
          item={item}
          loose={loose}
          setLoose={setLoose}
          setWeights={setWeights}
          weights={weights}
        />

        {total ? (
          <div className="flex items-baseline justify-between rounded-2xl border p-3">
            <span className="text-muted-foreground text-sm">
              {adding && line ? "Novo total" : "Total"}
            </span>
            <span className="font-semibold tabular-nums">
              {adding && line ? `${line.full} + ${full} = ` : ""}
              {qtyText(total.qty, item)}
              {total.estimated ? <Tag tone="warn">estimado</Tag> : null}
            </span>
          </div>
        ) : null}
      </div>
    </FullPage>
  );
}

/**
 * Open bottles (weighed) and loose quantity. Hidden behind a tap for
 * bottles, where they are rare; shown at once for things counted by weight.
 */
function OpenAndLoose({
  item,
  weights,
  setWeights,
  loose,
  setLoose,
}: {
  item: InvItem;
  weights: number[];
  setWeights: (f: (w: number[]) => number[]) => void;
  loose: number | undefined;
  setLoose: (v: number | undefined) => void;
}) {
  const [weight, setWeight] = useState<number | undefined>(undefined);
  const byWeight = item.unit === "g";
  const [more, setMore] = useState(
    byWeight || weights.length > 0 || Boolean(loose)
  );
  if (item.unit === "un") {
    return null;
  }
  if (!more) {
    return (
      <button
        className="w-full rounded-xl border border-dashed py-3 text-muted-foreground text-sm"
        onClick={() => setMore(true)}
        type="button"
      >
        + Garrafa aberta ou quantidade solta
      </button>
    );
  }
  const addWeight = () => {
    if (weight !== undefined && weight > 0) {
      setWeights((w) => [...w, weight]);
      setWeight(undefined);
    }
  };
  return (
    <div className="space-y-4">
      {item.emptyG ? (
        <div className={cn(CARD, "space-y-3 p-3")}>
          <p className="font-medium text-sm">
            {item.container}s abertas: peso na balança (g)
          </p>
          <div className="flex gap-2">
            <NumberInput
              className="h-12 text-lg"
              onChange={setWeight}
              placeholder="ex.: 825"
              value={weight}
            />
            <Button className="h-12" disabled={!weight} onClick={addWeight}>
              Somar
            </Button>
          </div>
          {weights.length ? (
            <ul className="space-y-1">
              {weights.map((w, i) => {
                const c = contentOfWeight(w, item);
                return (
                  <li
                    className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm"
                    key={`${i}-${w}`}
                  >
                    <span className="tabular-nums">{num(w, 1)} g</span>
                    <span className="tabular-nums">
                      = {c ? `${num(c.qty, 0)} ${item.unit}` : "?"}
                      {c?.estimated ? " (estimado)" : ""}
                    </span>
                    <button
                      aria-label="Remover peso"
                      className="flex size-8 items-center justify-center text-muted-foreground"
                      onClick={() =>
                        setWeights((ws) => ws.filter((_, j) => j !== i))
                      }
                      type="button"
                    >
                      ✕
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">
          Para pesar {item.container}s abertas, pese antes uma vazia e uma cheia
          deste item na aba Itens.
        </p>
      )}
      <Field
        hint={
          byWeight
            ? "Peso sem embalagem (ex.: queijo, carne)."
            : "Quantidade medida fora das garrafas."
        }
        label={`Solto (${item.unit})`}
      >
        <NumberInput className="h-12" onChange={setLoose} value={loose} />
      </Field>
    </div>
  );
}

/** Before closing: what changes, item by item, and in value. */
function Review({
  countId,
  data,
  lines,
  onClose,
}: {
  countId: Id<"invCounts">;
  data: InvOverview;
  lines: Line[];
  onClose: () => void;
}) {
  const fmt = useMoney();
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => {
    const totals = new Map<string, number>();
    for (const l of lines) {
      totals.set(l.itemId, (totals.get(l.itemId) ?? 0) + l.qty);
    }
    return [...totals]
      .map(([id, counted]) => {
        const item = data.items.find((i) => i._id === id);
        if (!item) {
          return null;
        }
        const diff = counted - item.qty;
        return { item, counted, diff, value: diff * (item.avgCost ?? 0) };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort(
        (a, b) =>
          Math.abs(b.value) - Math.abs(a.value) ||
          Math.abs(b.diff) - Math.abs(a.diff)
      );
  }, [lines, data.items]);
  const totalDiff = rows.reduce((s, r) => s + r.value, 0);
  const uncounted = data.items.filter(
    (i) => i.active && !rows.some((r) => r.item._id === i._id)
  ).length;

  const close = async () => {
    setBusy(true);
    const r = await sendPos(api.inv.closeCount, { countId });
    setBusy(false);
    if (r) {
      onClose();
    }
  };
  const discard = async () => {
    if (window.confirm("Apagar esta contagem e tudo o que foi contado nela?")) {
      await sendPos(api.inv.deleteCount, { countId });
      onClose();
    }
  };
  return (
    <FullPage
      footer={
        <div className="flex gap-2">
          <Button onClick={discard} variant="outline">
            Apagar contagem
          </Button>
          <Button className="flex-1" disabled={busy} onClick={close}>
            Fechar e atualizar o estoque
          </Button>
        </div>
      }
      onClose={onClose}
      open
      subtitle={`${rows.length} itens contados${uncounted ? ` · ${uncounted} não contados mantêm o saldo atual` : ""}`}
      title="Revisar a contagem"
    >
      <div className="mx-auto max-w-2xl space-y-3 p-4">
        {data.seeCosts ? (
          <p className={cn(CARD, "text-sm")}>
            Diferença total:{" "}
            <span
              className={cn(
                "font-semibold tabular-nums",
                totalDiff < 0 && "text-destructive"
              )}
            >
              {fmt(totalDiff)}
            </span>
          </p>
        ) : null}
        <div className="overflow-x-auto rounded-2xl border bg-card">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground text-xs">
              <tr>
                <th className="px-3 py-2 text-left font-normal">Item</th>
                <th className="px-3 py-2 text-right font-normal">Sistema</th>
                <th className="px-3 py-2 text-right font-normal">Contado</th>
                <th className="px-3 py-2 text-right font-normal">Diferença</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.item._id}>
                  <td className="px-3 py-2">{r.item.name}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {qtyText(r.item.qty, r.item)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {qtyText(r.counted, r.item)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2 text-right tabular-nums",
                      r.diff < 0 && "text-destructive"
                    )}
                  >
                    {r.diff === 0 ? "—" : qtyText(r.diff, r.item)}
                    {data.seeCosts && r.value ? (
                      <span className="block text-xs">{fmt(r.value)}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </FullPage>
  );
}
