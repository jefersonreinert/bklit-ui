"use client";

import { type ReactNode, useMemo, useState } from "react";

import { CountryFlag, CountrySelect } from "@/components/country-select";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/convex/_generated/api";
import { drawSubject } from "@/lib/flyers/ai";
import { Icon, type IconName } from "@/lib/icons";
import { descriptionWithSize, nameWithSize } from "@/lib/inventory/sizes";
import {
  INV_CATEGORIES,
  type InvUnit,
  invCategoryLabel,
} from "@/lib/inventory/units";
import { usedIn } from "@/lib/inventory/used-in";
import { sendPos, useCompany, usePos, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { FlyersOf } from "../flyers/gallery";
import { MediaPicker, MediaThumb } from "../media-picker";
import { BarcodeScanner } from "../scan/barcode-scanner";
import { KIND_LABEL } from "./moves";
import {
  dateText,
  Field,
  type InvItem,
  NumberInput,
  num,
  qtyText,
  SELECT,
  useMoney,
} from "./shared";
import { SizeCopy } from "./size-copy";

/**
 * One stock item, on the whole screen: the picture stays on the left;
 * name, balance, data, the cocktails that use it and its latest movements
 * are on the right (one column on a phone).
 */

interface Draft {
  name: string;
  category: string;
  unit: InvUnit;
  size: number | undefined;
  container: string;
  barcodes: string[];
  emptyG: number | undefined;
  fullG: number | undefined;
  abv: number | undefined;
  sku: string;
  note: string;
  /** Country of origin, English short name ("" = none). */
  country: string;
  min: number | undefined;
  par: number | undefined;
  /** Cost of one container (the screen's unit); saved per base unit. */
  containerCost: number | undefined;
}

function draftOf(item: InvItem | null, code: string): Draft {
  const size = item?.size ?? 700;
  const per = (n: number | undefined) =>
    n === undefined ? undefined : Math.round((n / size) * 1000) / 1000;
  return {
    name: item?.name ?? "",
    category: item?.category ?? "spirits",
    unit: item?.unit ?? "ml",
    size: item?.size ?? 700,
    container: item?.container ?? "garrafa",
    barcodes: item?.barcodes ?? (code ? [code] : []),
    emptyG: item?.emptyG,
    fullG: item?.fullG,
    abv: item?.abv,
    sku: item?.sku ?? "",
    note: item?.note ?? "",
    country: item?.country ?? "",
    // Levels show in containers, stored in the base unit
    min: per(item?.min),
    par: per(item?.par),
    containerCost:
      item?.avgCost !== null && item?.avgCost !== undefined && item.avgCost > 0
        ? Math.round(item.avgCost * size * 100) / 100
        : undefined,
  };
}

/** Bottles (ml) can be copied in another size. */
const copyable = (item: InvItem | null, unit: InvUnit) =>
  item !== null && unit === "ml";

const UNIT_LABEL: Record<InvUnit, string> = { ml: "ml", g: "g", un: "unidade" };

const CHIP =
  "inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs";

/** A titled card of the item page. */
function Section({
  title,
  hint,
  icon,
  aside,
  children,
}: {
  title: string;
  hint?: string;
  icon: IconName;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-3xl border bg-card p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
          <Icon className="size-[18px]" name={icon} />
        </span>
        <div className="min-w-0 flex-1 self-center">
          <h3 className="font-semibold text-[15px]">{title}</h3>
          {hint ? (
            <p className="mt-0.5 text-muted-foreground text-xs">{hint}</p>
          ) : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Stat({
  label,
  value,
  sub,
  warn,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  warn?: boolean;
}) {
  return (
    <div className="min-w-0 bg-card p-4 lg:p-5">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p
        className={cn(
          "mt-1 font-semibold text-lg tabular-nums leading-tight lg:text-2xl",
          warn && "text-destructive"
        )}
      >
        {value}
      </p>
      {sub ? (
        <p className="mt-1 text-muted-foreground text-xs">{sub}</p>
      ) : null}
    </div>
  );
}

/** Balance against the minimum and the ideal being edited (base unit). */
function LevelBar({
  qty,
  min,
  par,
}: {
  qty: number;
  min?: number;
  par?: number;
}) {
  const top = Math.max(par ?? 0, min ?? 0, qty);
  if (!(top > 0 && (min || par))) {
    return null;
  }
  const at = (n: number) => `${Math.min(100, Math.max(0, (n / top) * 100))}%`;
  const low = min !== undefined && qty < min;
  return (
    <div className="space-y-1.5">
      <div
        aria-label="Nível do estoque"
        aria-valuemax={top}
        aria-valuemin={0}
        aria-valuenow={Math.max(0, qty)}
        className="relative h-2.5 rounded-full bg-muted"
        role="meter"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width]",
            low ? "bg-destructive" : "bg-emerald-600"
          )}
          style={{ width: at(qty) }}
        />
        {min ? (
          <span
            className="absolute -inset-y-1 w-0.5 rounded bg-foreground"
            style={{ left: at(min) }}
          />
        ) : null}
      </div>
      <p
        className={cn(
          "text-xs",
          low ? "text-destructive" : "text-muted-foreground"
        )}
      >
        {low ? "Abaixo do mínimo" : "Acima do mínimo"}
      </p>
    </div>
  );
}

/** Name, origin, tags and the balance in numbers. */
function Headline({
  item,
  d,
  set,
  seeCosts,
}: {
  item: InvItem | null;
  d: Draft;
  set: (patch: Partial<Draft>) => void;
  seeCosts: boolean;
}) {
  const fmt = useMoney();
  const low = item?.min !== undefined && item.qty < item.min;
  const per = item && item.unit !== "un" ? item.size : 1;
  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <label className="block">
          <span className="font-medium text-muted-foreground text-xs">
            Nome
          </span>
          <span className="mt-1 flex items-center gap-3 border-b pb-2 focus-within:border-foreground">
            <CountryFlag size={28} value={d.country || undefined} />
            <input
              autoFocus={!item}
              className="w-full min-w-0 bg-transparent font-semibold text-2xl tracking-tight outline-none placeholder:text-muted-foreground/60 lg:text-4xl"
              onChange={(e) => set({ name: e.target.value })}
              placeholder="Ex.: Gin Tanqueray 70cl"
              value={d.name}
            />
            <Icon
              className="size-5 shrink-0 text-muted-foreground"
              name="IconPencil"
            />
          </span>
        </label>
        <div className="flex flex-wrap gap-2">
          <span className={CHIP}>{invCategoryLabel(d.category)}</span>
          {d.unit !== "un" && d.size ? (
            <span className={cn(CHIP, "tabular-nums")}>
              {d.size} {UNIT_LABEL[d.unit]}
            </span>
          ) : null}
          {d.abv !== undefined ? (
            <span className={cn(CHIP, "tabular-nums")}>{d.abv}% vol.</span>
          ) : null}
          {d.barcodes.length || isFresh(d) ? null : (
            <span
              className={cn(
                CHIP,
                "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
              )}
            >
              Sem código de barras
            </span>
          )}
          {item && !item.active ? <span className={CHIP}>Arquivado</span> : null}
        </div>
      </div>
      {item ? (
        <div
          className={cn(
            "grid grid-cols-2 gap-px overflow-hidden rounded-3xl border bg-border",
            seeCosts && "2xl:grid-cols-4"
          )}
        >
          <Stat label="Em estoque" value={qtyText(item.qty, item)} warn={low} />
          {seeCosts ? (
            <>
              <Stat
                label="Valor em estoque"
                value={fmt(Math.max(0, item.qty) * (item.avgCost ?? 0))}
              />
              <Stat
                label="Custo médio"
                sub={
                  item.avgCost
                    ? item.unit === "un"
                      ? "por unidade"
                      : `${num(per)} ${UNIT_LABEL[item.unit]}`
                    : undefined
                }
                value={item.avgCost ? fmt(item.avgCost * per) : "—"}
              />
            </>
          ) : null}
          <Stat
            label="Última contagem"
            value={item.lastCountAt ? dateText(item.lastCountAt) : "—"}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Cocktails and dishes whose technical sheet uses the item. */
function UsedIn({ item }: { item: InvItem }) {
  const company = useCompany();
  const list = usePosQuery(api.recipes.list, { company });
  const uses = useMemo(
    () => (list ? usedIn(item._id, list.recipes) : []),
    [list, item._id]
  );
  if (!list) {
    return null;
  }
  return (
    <Section
      aside={
        uses.length ? (
          <span className="self-center rounded-full bg-muted px-2.5 py-1 text-xs tabular-nums">
            {uses.length}
          </span>
        ) : null
      }
      icon="IconCocktail"
      title="Onde é usado"
    >
      {uses.length ? (
        <ul className="grid max-h-80 gap-2 overflow-y-auto 2xl:grid-cols-2">
          {uses.map((u) => (
            <li
              className="flex items-center gap-3 rounded-2xl bg-muted/50 p-2 pr-3"
              key={u.id}
            >
              {u.image ? (
                <MediaThumb className="size-11" image={u.image} />
              ) : (
                <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-background">
                  <Icon
                    className="size-5 text-muted-foreground"
                    name="IconCocktail"
                  />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-sm">
                  {u.name}
                </span>
                <span className="block truncate text-muted-foreground text-xs tabular-nums">
                  {u.qty === null
                    ? u.via
                    : `${num(u.qty)} ${item.unit === "un" ? "un" : item.unit}`}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">
          Nenhuma ficha técnica usa este item ainda.
        </p>
      )}
    </Section>
  );
}

/** Latest entries and exits of the item in this bar. */
function LastMoves({ item }: { item: InvItem }) {
  const company = useCompany();
  const moves = usePosQuery(api.inv.moves, {
    company,
    itemId: item._id,
    limit: 8,
  });
  if (!moves) {
    return null;
  }
  return (
    <Section icon="IconHistory" title="Últimos movimentos">
      {moves.length ? (
        <ul className="divide-y">
          {moves.map((m) => (
            <li
              className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0"
              key={m._id}
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm">{KIND_LABEL[m.kind]}</p>
                <p className="truncate text-muted-foreground text-xs">
                  {dateText(m.at)} · {m.userName}
                  {m.note ? ` · ${m.note}` : ""}
                </p>
              </div>
              <p
                className={cn(
                  "shrink-0 font-medium text-sm tabular-nums",
                  m.qty < 0 ? "text-destructive" : "text-emerald-600"
                )}
              >
                {m.qty > 0 ? "+" : ""}
                {qtyText(m.qty, item)}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">Nenhum movimento ainda.</p>
      )}
    </Section>
  );
}

/** Drinks that can have a flyer (same list as convex/flyers.ts). */
const FLYER_CATEGORIES = new Set([
  "wine",
  "sparkling",
  "spirits",
  "liqueur",
  "beer",
]);

/** Fruit, vegetables and herbs: no barcode, alcohol or bottle to weigh. */
const isFresh = (d: Draft) => drawSubject(d.category) === "produce";

export function ItemPage({
  item,
  code,
  seeCosts,
  onClose,
}: {
  item: InvItem | null;
  code: string;
  seeCosts: boolean;
  onClose: () => void;
}) {
  const company = useCompany();
  const { settings } = usePos();
  const [start] = useState<Draft>(() => draftOf(item, code));
  const [d, setD] = useState<Draft>(start);
  const dirty = JSON.stringify(d) !== JSON.stringify(start);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [copying, setCopying] = useState(false);
  const set = (patch: Partial<Draft>) => setD((p) => ({ ...p, ...patch }));
  const size = d.unit === "un" ? 1 : (d.size ?? 0);
  const weighable = d.unit !== "un";

  const save = async () => {
    setBusy(true);
    const toBase = (n: number | undefined) =>
      n === undefined ? undefined : n * size;
    const id = await sendPos(api.inv.saveItem, {
      company,
      id: item?._id,
      name: d.name,
      category: d.category,
      unit: d.unit,
      size,
      container: d.container,
      barcodes: d.barcodes,
      emptyG: weighable ? d.emptyG : undefined,
      fullG: weighable ? d.fullG : undefined,
      abv: d.abv,
      sku: d.sku,
      note: d.note,
      country: d.country,
      min: toBase(d.min),
      par: toBase(d.par),
      avgCost:
        seeCosts && d.containerCost !== undefined && size > 0
          ? d.containerCost / size
          : undefined,
    });
    setBusy(false);
    if (id) {
      onClose();
    }
  };

  /** Same item in another bottle size: size in the name and the note. */
  const duplicate = async (ml: number) => {
    const id = await sendPos(api.inv.saveItem, {
      company,
      name: nameWithSize(d.name, ml),
      category: d.category,
      unit: d.unit,
      size: ml,
      container: d.container,
      barcodes: [],
      abv: d.abv,
      note: descriptionWithSize(d.note, ml),
      country: d.country,
    });
    if (id) {
      setCopying(false);
      onClose();
    }
  };

  const archive = async () => {
    if (!item) {
      return;
    }
    await sendPos(api.inv.setItemActive, {
      company,
      id: item._id,
      active: !item.active,
    });
    onClose();
  };

  const fresh = isFresh(d);
  const showWeights =
    weighable && (!fresh || Boolean(d.emptyG) || Boolean(d.fullG));
  const base = (n: number | undefined) =>
    n === undefined ? undefined : n * size;

  return (
    <FullPage
      footer={
        <div className="flex items-center gap-2 lg:px-4">
          {item ? (
            <Button onClick={archive} variant="outline">
              {item.active ? "Arquivar" : "Reativar"}
            </Button>
          ) : null}
          {copyable(item, d.unit) ? (
            <Button
              aria-label="Duplicar com outro tamanho"
              onClick={() => setCopying(true)}
              variant="outline"
            >
              <Icon name="IconSquareBehindSquare1" size={18} />
              <span className="hidden sm:inline">Duplicar</span>
            </Button>
          ) : null}
          <p
            aria-live="polite"
            className="ml-auto hidden text-muted-foreground text-sm sm:block"
          >
            {dirty ? "Alterações não salvas" : ""}
          </p>
          <Button
            className="flex-1 sm:min-w-48 sm:flex-none"
            disabled={busy || !d.name.trim() || !(size > 0)}
            onClick={save}
          >
            Salvar
          </Button>
        </div>
      }
      onClose={onClose}
      open
      title={item ? item.name : "Novo item de estoque"}
    >
      <div className="grid items-start gap-6 p-4 lg:grid-cols-[minmax(18rem,26rem)_minmax(0,1fr)] lg:gap-8 lg:p-8">
        <div className="space-y-3 lg:sticky lg:top-8">
          <MediaPicker
            company={company}
            fromName={drawSubject(item?.category ?? "") !== "product"}
            id={item?._id ?? ""}
            image={item?.image}
            kinds={["image"]}
            large
            target="item"
          />
          {item ? (
            <p className="text-muted-foreground text-xs">
              A foto também aparece no produto do POS com o mesmo nome.
            </p>
          ) : null}
        </div>

        <div className="min-w-0 space-y-6">
          <Headline d={d} item={item} seeCosts={seeCosts} set={set} />
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <div className="min-w-0 space-y-4">
              <Section icon="IconPackage" title="Produto">
                <Field label="País de origem">
                  <CountrySelect
                    onChange={(country) => set({ country: country ?? "" })}
                    value={d.country || undefined}
                    wine={d.category === "wine"}
                  />
                </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Categoria">
              <SelectField
                className={SELECT}
                onChange={(e) => set({ category: e.target.value })}
                value={d.category}
              >
                {INV_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field label="Unidade de controle">
              <SelectField
                className={SELECT}
                onChange={(e) => {
                  const unit = e.target.value as InvUnit;
                  set({
                    unit,
                    size: unit === "un" ? 1 : d.size,
                    container: unit === "un" ? "un" : d.container,
                  });
                }}
                value={d.unit}
              >
                <option value="ml">ml (líquidos)</option>
                <option value="g">g (peso)</option>
                <option value="un">unidade</option>
              </SelectField>
            </Field>
          </div>
          <div
            className={cn(
              "grid gap-3",
              d.unit === "un"
                ? "grid-cols-1"
                : fresh && d.abv === undefined
                  ? "grid-cols-2"
                  : "grid-cols-2 sm:grid-cols-3"
            )}
          >
            {d.unit !== "un" ? (
              <>
                <Field label="Embalagem">
                  <Input
                    onChange={(e) => set({ container: e.target.value })}
                    placeholder="garrafa"
                    value={d.container}
                  />
                </Field>
                <Field label={`Conteúdo (${UNIT_LABEL[d.unit]})`}>
                  <NumberInput
                    onChange={(v) => set({ size: v })}
                    placeholder="700"
                    value={d.size}
                  />
                </Field>
              </>
            ) : null}
            {fresh && d.abv === undefined ? null : (
              <Field label="Teor alcoólico (%)">
                <NumberInput
                  onChange={(v) => set({ abv: v })}
                  placeholder="40"
                  value={d.abv}
                />
              </Field>
            )}
          </div>
              </Section>

              <Section icon="IconCoins" title="Estoque e custo">
                {item ? (
                  <LevelBar min={base(d.min)} par={base(d.par)} qty={item.qty} />
                ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={`Mínimo (${d.unit === "un" ? "un" : `${d.container}s`})`}
            >
              <NumberInput onChange={(v) => set({ min: v })} value={d.min} />
            </Field>
            <Field
              label={`Ideal / par (${d.unit === "un" ? "un" : `${d.container}s`})`}
            >
              <NumberInput onChange={(v) => set({ par: v })} value={d.par} />
            </Field>
          </div>
          {seeCosts ? (
            <Field
              hint="Até os invoices entrarem, informe o custo de compra sem IVA. Depois ele vira o custo médio automático."
              label={`Custo por ${d.unit === "un" ? "unidade" : d.container} (${settings.currency ?? "EUR"})`}
            >
              <NumberInput
                onChange={(v) => set({ containerCost: v })}
                value={d.containerCost}
              />
            </Field>
          ) : null}
              </Section>

              {showWeights ? (
                <Section
                  hint="Pese uma garrafa vazia e uma cheia deste produto, com a tampa. Na contagem, a garrafa aberta vai na balança e o app calcula quanto resta."
                  icon="IconBottle"
                  title="Perfil da garrafa (para pesar)"
                >
            <div className="grid grid-cols-2 gap-3">
              <Field label="Vazia (g)">
                <NumberInput
                  onChange={(v) => set({ emptyG: v })}
                  value={d.emptyG}
                />
              </Field>
              <Field label="Cheia (g)">
                <NumberInput
                  onChange={(v) => set({ fullG: v })}
                  value={d.fullG}
                />
              </Field>
            </div>
            {item?.emptyEst && d.emptyG === item.emptyG ? (
              <p className="text-amber-600 text-xs dark:text-amber-400">
                O peso vazio é estimado: foi calculado pelo peso cheio e pelo
                teor alcoólico. Quando uma garrafa acabar, pese a vazia e
                corrija aqui.
              </p>
            ) : null}
            {d.emptyG && !d.fullG ? (
              <p className="text-amber-600 text-xs dark:text-amber-400">
                Sem o peso cheio, o app estima pelo teor alcoólico. Pese uma
                cheia para ficar exato.
              </p>
            ) : null}
                </Section>
              ) : null}
            </div>

            <div className="min-w-0 space-y-4">
              {item ? <UsedIn item={item} /> : null}
              {item && FLYER_CATEGORIES.has(item.category) ? (
                <FlyersOf itemId={item._id} />
              ) : null}
              <Section
                hint="Escaneie ou digite; um item pode ter vários códigos (garrafa e caixa)."
                icon="IconBarcode"
                title="Códigos de barras"
              >
          <div className="flex flex-wrap gap-1.5">
            {d.barcodes.map((b) => (
              <span
                className="flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs tabular-nums"
                key={b}
              >
                {b}
                <button
                  aria-label={`Remover ${b}`}
                  onClick={() =>
                    set({ barcodes: d.barcodes.filter((x) => x !== b) })
                  }
                  type="button"
                >
                  ✕
                </button>
              </span>
            ))}
            <Button
              onClick={() => setScanning(true)}
              size="sm"
              variant="outline"
            >
              <Icon className="size-3.5" name="IconBarcode" />
              Adicionar
            </Button>
          </div>
              </Section>
              {item ? <LastMoves item={item} /> : null}
              <Section icon="IconNoteText" title="Outros">
          <div className="grid grid-cols-2 gap-3">
            <Field label="SKU / código interno">
              <Input
                onChange={(e) => set({ sku: e.target.value })}
                value={d.sku}
              />
            </Field>
            <Field label="Observação">
              <Input
                onChange={(e) => set({ note: e.target.value })}
                value={d.note}
              />
            </Field>
          </div>
              </Section>
            </div>
          </div>
        </div>
      </div>
      <BarcodeScanner
        onClose={() => setScanning(false)}
        onCode={(r) => {
          setScanning(false);
          if (!d.barcodes.includes(r.code)) {
            set({ barcodes: [...d.barcodes, r.code] });
          }
        }}
        open={scanning}
        title="Código do item"
      />
      {copying ? (
        <SizeCopy
          current={d.size}
          name={d.name}
          onClose={() => setCopying(false)}
          onPick={duplicate}
          what="item"
        />
      ) : null}
    </FullPage>
  );
}
