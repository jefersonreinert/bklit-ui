"use client";

import { useMemo, useState } from "react";
import { FullPage } from "@/components/dashboard/full-page";
import { Input } from "@/components/ui/input";
import { PocketPass, type PocketPassItem } from "@/components/ui/pocket-pass";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { useT } from "@/lib/i18n";
import { appLocale } from "@/lib/i18n/locale";
import { Icon } from "@/lib/icons";
import { money, useCompany, usePos, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { FlyerAiSettingsView } from "./flyers/ai-settings";
import { FlyersSection } from "./flyers/gallery";
import { useCan } from "./pos-auth";
import { type OpenWine, WinePage } from "./wine-page";
import { WmCardReader } from "./wm-card-reader";

/**
 * Wine Monitor: a read-only mirror of the By The Glass dispensers' portal
 * (Wine Monitor Online), refreshed every 15 minutes by
 * services/wine-monitor-sync. Machines with the ml left in every bottle,
 * pours, wines, cards and the activity log. Nothing here changes the
 * machines: prices, bottles and cards are still managed in the portal.
 */

type Triple = [number | null, number | null, number | null];

interface Dispenser {
  code: string;
  name: string;
  model?: string;
  positions: number;
  valid: boolean;
  lastSeen?: number;
}

interface Position {
  dispenser: string;
  position: number;
  sku?: string;
  wine?: string;
  variety?: string;
  changedAt?: number;
  calibration?: number;
  residueMl: number;
  prices: Triple;
  doses: Triple;
}

interface Wine {
  valid: boolean;
  name: string;
  sku?: string;
  description?: string;
  vintage?: string;
  producer?: string;
  origin?: string;
  variety?: string;
  title1?: string;
  title2?: string;
  volumeMl?: number;
  lifespanDays?: number;
  doses: Triple;
  minResidueMl?: number;
  prices: Triple;
}

interface Card {
  cardId: string;
  kind: "credit" | "debit";
  valid: boolean;
  branch?: string;
  clientId?: string;
  firstName?: string;
  surname?: string;
  label?: string;
  email?: string;
  discount: number;
  balance: number;
  limit?: number;
  lastAt?: number;
}

type Section =
  | "machines"
  | "sales"
  | "wines"
  | "flyers"
  | "cards"
  | "reader"
  | "activity"
  | "ai";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "machines", label: "Máquinas" },
  { id: "sales", label: "Vendas" },
  { id: "wines", label: "Vinhos" },
  { id: "flyers", label: "Flyers" },
  { id: "cards", label: "Cartões" },
  { id: "reader", label: "Leitor de cartões" },
  { id: "activity", label: "Atividade" },
  { id: "ai", label: "IA e chaves" },
];

const CARD = "rounded-2xl border bg-card p-4";
const BOTTLE_ML = 750;
/** A bottle is "running out" below a medium glass plus a small one. */
const LOW_ML = 150;
const STALE_MS = 40 * 60_000;

const n = (v: number) =>
  new Intl.NumberFormat(appLocale(), { maximumFractionDigits: 1 }).format(v);
const dateText = (t: number) =>
  new Date(t).toLocaleString(appLocale(), {
    dateStyle: "short",
    timeStyle: "short",
  });
const ago = (t: number) => {
  const min = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (min < 1) {
    return "agora";
  }
  if (min < 60) {
    return `há ${min} min`;
  }
  const h = Math.round(min / 60);
  return h < 48 ? `há ${h} h` : dateText(t);
};
const startOfDay = (daysAgo = 0) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
};

function useMoney() {
  const { settings } = usePos();
  return (v: number) => money(v, settings.currency);
}

function Tile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "warn";
}) {
  return (
    <div className={CARD}>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p
        className={cn(
          "mt-1 font-semibold text-xl tabular-nums",
          tone === "warn" && "text-destructive"
        )}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-0.5 text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex justify-center py-10">
      <Spinner />
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div
      className={cn(CARD, "py-10 text-center text-muted-foreground text-sm")}
    >
      {text}
    </div>
  );
}

function Search({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <Icon
        className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        name="IconMagnifyingGlass"
      />
      <Input
        className="pl-9"
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        value={value}
      />
    </div>
  );
}

function Pills<T extends string>({
  items,
  value,
  onChange,
}: {
  items: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const tr = useT();
  return (
    <div className="flex w-max gap-1 rounded-full border bg-card p-1">
      {items.map((s) => (
        <button
          className={cn(
            "shrink-0 rounded-full px-3 py-1.5 text-sm transition-colors",
            value === s.id
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground"
          )}
          key={s.id}
          onClick={() => onChange(s.id)}
          type="button"
        >
          {tr(s.label)}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------- machines ------------------------------- */

function useWmState() {
  const company = useCompany();
  return usePosQuery(api.winemonitor.state, { company }) as
    | {
        takenAt: number;
        syncedAt: number;
        node: Record<string, string | undefined> | null;
        dispensers: Dispenser[];
        positions: Position[];
        wines: Wine[];
      }
    | null
    | undefined;
}

function seenText(online: boolean, lastSeen?: number) {
  if (online) {
    return "online";
  }
  return lastSeen ? `visto ${dateText(lastSeen)}` : "sem sinal";
}

/** What the wine page shows first: where the wine is and its prices. */
function openWine(
  name: string,
  sku: string | undefined,
  at: Position[],
  doses: Triple,
  prices: Triple,
  fmt: (v: number) => string
): OpenWine {
  return {
    name,
    sku,
    details: [
      {
        label: "Na máquina",
        value: at
          .map((p) => `${p.dispenser} #${p.position} · ${n(p.residueMl)} ml`)
          .join(", "),
      },
      {
        label: "Doses e preços",
        value: [0, 1, 2]
          .filter((i) => doses[i] && prices[i])
          .map((i) => `${doses[i]} ml ${fmt(prices[i] ?? 0)}`)
          .join(" · "),
      },
    ],
  };
}

function BottleTile({
  p,
  volume,
  onOpen,
}: {
  p: Position;
  volume: number;
  onOpen: () => void;
}) {
  const pct = Math.max(0, Math.min(1, p.residueMl / volume));
  const low = p.wine && p.residueMl < LOW_ML;
  return (
    <button
      className={cn(
        "flex flex-col gap-1.5 rounded-xl border p-2.5 text-left transition-colors enabled:hover:border-foreground/40",
        low && "border-destructive/50 bg-destructive/5"
      )}
      disabled={!p.wine}
      onClick={onOpen}
      title={p.wine ?? ""}
      type="button"
    >
      <div className="flex items-center justify-between gap-1 text-xs">
        <span className="font-medium text-muted-foreground tabular-nums">
          #{p.position}
        </span>
        <span
          className={cn(
            "font-semibold tabular-nums",
            low && "text-destructive"
          )}
        >
          {n(p.residueMl)} ml
        </span>
      </div>
      <p className="line-clamp-2 min-h-[2lh] text-xs leading-tight">
        {p.wine ?? "—"}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full",
            low ? "bg-destructive" : "bg-foreground/70"
          )}
          style={{ width: `${pct * 100}%` }}
        />
      </div>
    </button>
  );
}

function Machines() {
  const [open, setOpen] = useState<OpenWine | null>(null);
  const state = useWmState();
  const company = useCompany();
  const todayFrom = useMemo(() => startOfDay(), []);
  const today = usePosQuery(api.winemonitor.sales, {
    company,
    from: todayFrom,
  });
  const fmt = useMoney();
  const [onlyLow, setOnlyLow] = useState(false);

  if (state === undefined) {
    return <Loading />;
  }
  if (state === null) {
    return (
      <Empty text="Ainda não chegou nenhum dado do Wine Monitor. A sincronização roda a cada 15 minutos." />
    );
  }
  const volumeOf = new Map(
    state.wines.map((w) => [w.sku ?? w.name, w.volumeMl ?? BOTTLE_ML])
  );
  const low = state.positions.filter((p) => p.wine && p.residueMl < LOW_ML);
  const totalMl = state.positions.reduce((s, p) => s + p.residueMl, 0);
  const revenue = (today ?? []).reduce((s, r) => s + r.price, 0);
  const stale = Date.now() - state.takenAt > STALE_MS;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          hint={`${state.positions.length} posições`}
          label="Vinho nas máquinas"
          value={`${n(totalMl / 1000)} L`}
        />
        <Tile
          hint={`abaixo de ${LOW_ML} ml`}
          label="Garrafas acabando"
          tone={low.length ? "warn" : undefined}
          value={String(low.length)}
        />
        <Tile
          hint={`${today?.length ?? 0} doses`}
          label="Vendas hoje"
          value={today === undefined ? "…" : fmt(revenue)}
        />
        <Tile
          hint={dateText(state.takenAt)}
          label="Sincronizado"
          tone={stale ? "warn" : undefined}
          value={ago(state.takenAt)}
        />
      </div>

      <label className="flex w-max items-center gap-2 text-sm">
        <input
          checked={onlyLow}
          onChange={(e) => setOnlyLow(e.target.checked)}
          type="checkbox"
        />
        Mostrar só garrafas acabando
      </label>

      {state.dispensers.map((d) => {
        const ps = state.positions
          .filter((p) => p.dispenser === d.name)
          .filter((p) => !onlyLow || (p.wine && p.residueMl < LOW_ML))
          .sort((a, b) => a.position - b.position);
        if (onlyLow && !ps.length) {
          return null;
        }
        const online =
          d.lastSeen !== undefined && state.takenAt - d.lastSeen < 15 * 60_000;
        return (
          <section className={CARD} key={d.code}>
            <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Icon className="size-4" name="IconBottle" />
              <h3 className="font-semibold">{d.name}</h3>
              <span className="text-muted-foreground text-xs">
                {d.model} · {d.positions} posições · nº {d.code}
              </span>
              <span
                className={cn(
                  "ml-auto flex items-center gap-1.5 text-xs",
                  online ? "text-emerald-600" : "text-destructive"
                )}
              >
                <span
                  className={cn(
                    "size-2 rounded-full",
                    online ? "bg-emerald-500" : "bg-destructive"
                  )}
                />
                {seenText(online, d.lastSeen)}
              </span>
            </header>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
              {ps.map((p) => (
                <BottleTile
                  key={`${p.dispenser}-${p.position}`}
                  onOpen={() =>
                    setOpen(
                      openWine(
                        p.wine ?? "",
                        p.sku,
                        state.positions.filter(
                          (x) => x.wine === p.wine && x.sku === p.sku
                        ),
                        p.doses,
                        p.prices,
                        fmt
                      )
                    )
                  }
                  p={p}
                  volume={volumeOf.get(p.sku ?? p.wine ?? "") ?? BOTTLE_ML}
                />
              ))}
            </div>
          </section>
        );
      })}

      {state.node ? (
        <p className="text-muted-foreground text-xs">
          Central Wine Monitor: {state.node.version} · CPU {state.node.cpu} ·
          RAM {state.node.ram} · disco {state.node.hdd}
        </p>
      ) : null}
      {open ? <WinePage onClose={() => setOpen(null)} wine={open} /> : null}
    </div>
  );
}

/* --------------------------------- sales -------------------------------- */

type Range = "today" | "yesterday" | "week" | "month" | "7d" | "30d";
const RANGES: { id: Range; label: string }[] = [
  { id: "today", label: "Hoje" },
  { id: "yesterday", label: "Ontem" },
  { id: "week", label: "Esta semana" },
  { id: "month", label: "Este mês" },
  { id: "7d", label: "7 dias" },
  { id: "30d", label: "30 dias" },
];

/** Monday 00:00 of this week. */
const startOfWeek = () => startOfDay((new Date().getDay() + 6) % 7);
/** 1st of this month, 00:00. */
const startOfMonth = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(1);
  return d.getTime();
};

function rangeOf(r: Range): { from: number; to?: number } {
  if (r === "today") {
    return { from: startOfDay() };
  }
  if (r === "yesterday") {
    return { from: startOfDay(1), to: startOfDay() };
  }
  if (r === "week") {
    return { from: startOfWeek() };
  }
  if (r === "month") {
    return { from: startOfMonth() };
  }
  return { from: startOfDay(r === "7d" ? 6 : 29) };
}

function Sales({ onCard }: { onCard: (cardId: string) => void }) {
  const company = useCompany();
  const fmt = useMoney();
  const [range, setRange] = useState<Range>("today");
  const [view, setView] = useState<"wines" | "machines" | "cards" | "pours">(
    "wines"
  );
  const args = useMemo(() => rangeOf(range), [range]);
  const rows = usePosQuery(api.winemonitor.sales, { company, ...args });

  const byWine = useMemo(() => {
    const m = new Map<
      string,
      {
        wine: string;
        sku?: string;
        doses: Map<number, number>;
        ml: number;
        total: number;
      }
    >();
    for (const r of rows ?? []) {
      const k = r.sku ?? r.wine;
      const e = m.get(k) ?? {
        wine: r.wine,
        sku: r.sku,
        doses: new Map(),
        ml: 0,
        total: 0,
      };
      e.doses.set(r.ml, (e.doses.get(r.ml) ?? 0) + 1);
      e.ml += r.ml;
      e.total += r.price;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [rows]);

  const byMachine = useMemo(() => {
    const m = new Map<string, { pours: number; ml: number; total: number }>();
    for (const r of rows ?? []) {
      const e = m.get(r.dispenser) ?? { pours: 0, ml: 0, total: 0 };
      e.pours++;
      e.ml += r.ml;
      e.total += r.price;
      m.set(r.dispenser, e);
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [rows]);

  const byCard = useMemo(() => {
    const m = new Map<
      string,
      {
        pours: number;
        ml: number;
        total: number;
        last: number;
        wines: Set<string>;
      }
    >();
    for (const r of rows ?? []) {
      if (!r.cardId) {
        continue;
      }
      const e = m.get(r.cardId) ?? {
        pours: 0,
        ml: 0,
        total: 0,
        last: 0,
        wines: new Set<string>(),
      };
      e.pours++;
      e.ml += r.ml;
      e.total += r.price;
      e.last = Math.max(e.last, r.at);
      e.wines.add(r.wine);
      m.set(r.cardId, e);
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [rows]);

  const total = (rows ?? []).reduce((s, r) => s + r.price, 0);
  const ml = (rows ?? []).reduce((s, r) => s + r.ml, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pills items={RANGES} onChange={setRange} value={range} />
        <Pills
          items={[
            { id: "wines", label: "Por vinho" },
            { id: "machines", label: "Por máquina" },
            { id: "cards", label: "Por cartão" },
            { id: "pours", label: "Doses" },
          ]}
          onChange={setView}
          value={view}
        />
      </div>
      {rows === undefined ? (
        <Loading />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Faturamento" value={fmt(total)} />
            <Tile label="Doses" value={String(rows?.length ?? 0)} />
            <Tile label="Vinho servido" value={`${n(ml / 1000)} L`} />
            <Tile
              label="Ticket médio por dose"
              value={rows?.length ? fmt(total / rows.length) : "—"}
            />
          </div>
          {rows?.length ? null : (
            <Empty text="Nenhuma dose neste período. O histórico começa a ser guardado a partir da primeira sincronização." />
          )}
          {rows?.length && view === "wines" ? (
            <div className={cn(CARD, "overflow-x-auto p-0")}>
              <table className="w-full text-sm">
                <thead className="text-muted-foreground text-xs">
                  <tr className="border-b text-left">
                    <th className="px-4 py-2 font-medium">Vinho</th>
                    <th className="px-2 py-2 font-medium">Doses</th>
                    <th className="px-2 py-2 text-right font-medium">ml</th>
                    <th className="px-4 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {byWine.map((w) => (
                    <tr
                      className="border-b last:border-0"
                      key={w.sku ?? w.wine}
                    >
                      <td className="px-4 py-2">
                        {w.wine}
                        {w.sku ? (
                          <span className="ml-1 text-muted-foreground text-xs">
                            #{w.sku}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 text-muted-foreground text-xs">
                        {[...w.doses.entries()]
                          .sort((a, b) => a[0] - b[0])
                          .map(([d, c]) => `${c}× ${d} ml`)
                          .join(" · ")}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {n(w.ml)}
                      </td>
                      <td className="px-4 py-2 text-right font-medium tabular-nums">
                        {fmt(w.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {rows?.length && view === "machines" ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {byMachine.map(([name, e]) => (
                <div className={CARD} key={name}>
                  <p className="font-semibold">{name}</p>
                  <p className="mt-1 font-semibold text-xl tabular-nums">
                    {fmt(e.total)}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {e.pours} doses · {n(e.ml / 1000)} L
                  </p>
                </div>
              ))}
            </div>
          ) : null}
          {rows?.length && view === "cards" ? (
            <div className={cn(CARD, "overflow-x-auto p-0")}>
              <table className="w-full text-sm">
                <thead className="text-muted-foreground text-xs">
                  <tr className="border-b text-left">
                    <th className="px-4 py-2 font-medium">Cartão</th>
                    <th className="px-2 py-2 font-medium">Vinhos</th>
                    <th className="px-2 py-2 text-right font-medium">Doses</th>
                    <th className="px-2 py-2 text-right font-medium">ml</th>
                    <th className="px-2 py-2 font-medium">Último uso</th>
                    <th className="px-4 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {byCard.map(([cardId, e]) => (
                    <tr
                      className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                      key={cardId}
                      onClick={() => onCard(cardId)}
                    >
                      <td className="px-4 py-2 font-mono text-xs">
                        <button
                          className="underline-offset-2 hover:underline"
                          type="button"
                        >
                          {cardId}
                        </button>
                      </td>
                      <td className="max-w-72 truncate px-2 py-2 text-muted-foreground text-xs">
                        {[...e.wines].join(", ")}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {e.pours}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {n(e.ml)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-muted-foreground">
                        {dateText(e.last)}
                      </td>
                      <td className="px-4 py-2 text-right font-medium tabular-nums">
                        {fmt(e.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {rows?.length && view === "pours" ? (
            <div className={cn(CARD, "overflow-x-auto p-0")}>
              <table className="w-full text-sm">
                <thead className="text-muted-foreground text-xs">
                  <tr className="border-b text-left">
                    <th className="px-4 py-2 font-medium">Quando</th>
                    <th className="px-2 py-2 font-medium">Vinho</th>
                    <th className="px-2 py-2 font-medium">Máquina</th>
                    <th className="px-2 py-2 font-medium">Cartão</th>
                    <th className="px-2 py-2 text-right font-medium">ml</th>
                    <th className="px-4 py-2 text-right font-medium">Preço</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 500).map((r, i) => (
                    <tr
                      className="border-b last:border-0"
                      key={`${r.at}-${r.dispenser}-${i}`}
                    >
                      <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                        {dateText(r.at)}
                      </td>
                      <td className="px-2 py-2">{r.wine}</td>
                      <td className="whitespace-nowrap px-2 py-2">
                        {r.dispenser}
                      </td>
                      <td className="px-2 py-2 font-mono text-xs">
                        {r.cardId ? (
                          <button
                            className="underline-offset-2 hover:underline"
                            onClick={() => onCard(r.cardId as string)}
                            type="button"
                          >
                            {r.cardId}
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">
                        {r.ml}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {fmt(r.price)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/* --------------------------------- wines -------------------------------- */

function Wines() {
  const [open, setOpen] = useState<OpenWine | null>(null);
  const state = useWmState();
  const fmt = useMoney();
  const [q, setQ] = useState("");
  if (state === undefined) {
    return <Loading />;
  }
  if (state === null) {
    return <Empty text="Ainda não chegou nenhum dado do Wine Monitor." />;
  }
  const where = new Map<string, Position[]>();
  for (const p of state.positions) {
    const k = p.sku ?? p.wine ?? "";
    where.set(k, [...(where.get(k) ?? []), p]);
  }
  const s = q.trim().toLowerCase();
  const list = state.wines
    .filter((w) =>
      s
        ? [w.name, w.sku, w.producer, w.origin, w.variety, w.description]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(s)
        : true
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const loaded = state.wines.filter((w) => where.has(w.sku ?? w.name)).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Vinhos cadastrados" value={String(state.wines.length)} />
        <Tile label="Nas máquinas agora" value={String(loaded)} />
      </div>
      <Search
        onChange={setQ}
        placeholder="Buscar vinho, produtor, país, uva…"
        value={q}
      />
      <div className={cn(CARD, "overflow-x-auto p-0")}>
        <table className="w-full text-sm">
          <thead className="text-muted-foreground text-xs">
            <tr className="border-b text-left">
              <th className="px-4 py-2 font-medium">Vinho</th>
              <th className="px-2 py-2 font-medium">Origem</th>
              <th className="px-2 py-2 text-right font-medium">
                Doses e preços
              </th>
              <th className="px-4 py-2 font-medium">Na máquina</th>
            </tr>
          </thead>
          <tbody>
            {list.map((w) => {
              const at = where.get(w.sku ?? w.name) ?? [];
              const show = () =>
                setOpen(openWine(w.name, w.sku, at, w.doses, w.prices, fmt));
              return (
                <tr
                  className={cn(
                    "cursor-pointer border-b last:border-0 hover:bg-muted/50",
                    !w.valid && "opacity-50"
                  )}
                  key={`${w.sku}-${w.name}`}
                  onClick={show}
                >
                  <td className="px-4 py-2">
                    <button
                      className="text-left font-medium"
                      onClick={show}
                      type="button"
                    >
                      {w.name}
                    </button>
                    <p className="text-muted-foreground text-xs">
                      {[
                        w.sku ? `#${w.sku}` : null,
                        w.variety ?? w.description,
                        w.vintage,
                        w.producer,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </td>
                  <td className="px-2 py-2 text-muted-foreground">
                    {w.origin ?? "—"}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-right text-xs tabular-nums">
                    {[0, 1, 2]
                      .filter((i) => w.doses[i] && w.prices[i])
                      .map((i) => `${w.doses[i]} ml ${fmt(w.prices[i] ?? 0)}`)
                      .join(" · ")}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {at.length
                      ? at.map((p) => (
                          <span
                            className={cn(
                              "mr-1 inline-block whitespace-nowrap rounded-full border px-2 py-0.5",
                              p.residueMl < LOW_ML &&
                                "border-destructive/50 text-destructive"
                            )}
                            key={`${p.dispenser}-${p.position}`}
                          >
                            {p.dispenser} #{p.position} · {p.residueMl} ml
                          </span>
                        ))
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {open ? <WinePage onClose={() => setOpen(null)} wine={open} /> : null}
    </div>
  );
}

/* --------------------------------- cards -------------------------------- */

type CardFilter = "all" | "credit" | "debit" | "balance";

function matchesKind(c: Card, kind: CardFilter) {
  if (kind === "all") {
    return true;
  }
  if (kind === "balance") {
    return c.balance !== 0;
  }
  return c.kind === kind;
}

type CardPeriod = "today" | "week" | "month" | "all";
const CARD_PERIODS: { id: CardPeriod; label: string }[] = [
  { id: "today", label: "Hoje" },
  { id: "week", label: "Esta semana" },
  { id: "month", label: "Este mês" },
  { id: "all", label: "Tudo" },
];
type CardSort = "sales" | "pours" | "balance" | "last";
const CARD_SORTS: { id: CardSort; label: string }[] = [
  { id: "sales", label: "Mais vendas" },
  { id: "pours", label: "Mais doses" },
  { id: "balance", label: "Saldo" },
  { id: "last", label: "Uso mais recente" },
];
/** Wine-toned cards for the pocket. */
const WINE_TONES = [
  "#7b1e2b",
  "#9b2c3a",
  "#5c1622",
  "#b4475a",
  "#8a5a2b",
  "#3f2a3a",
  "#a8323e",
  "#6b2f45",
];

const periodFrom = (p: CardPeriod) =>
  p === "today"
    ? startOfDay()
    : p === "week"
      ? startOfWeek()
      : p === "month"
        ? startOfMonth()
        : 0;

function VinomadMark({ className }: { className?: string }) {
  return (
    // biome-ignore lint/performance/noImgElement: small static brand mark
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt=""
      className={cn(
        "rounded-full bg-white/90 object-contain p-[6%]",
        className
      )}
      height={40}
      src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/brands/vinomad.png`}
      width={40}
    />
  );
}

function Cards({ onCard }: { onCard: (cardId: string) => void }) {
  const company = useCompany();
  const data = usePosQuery(api.winemonitor.cards, { company }) as
    | { updatedAt: number; cards: Card[] }
    | null
    | undefined;
  const fmt = useMoney();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<CardFilter>("all");
  const [period, setPeriod] = useState<CardPeriod>("today");
  const [sort, setSort] = useState<CardSort>("sales");
  const [pulled, setPulled] = useState<string | null>(null);
  const from = useMemo(() => periodFrom(period), [period]);
  const rows = usePosQuery(api.winemonitor.sales, { company, from });

  /** Sales of each card in the period. */
  const usage = useMemo(() => {
    const m = new Map<
      string,
      { total: number; pours: number; ml: number; last: number }
    >();
    for (const r of rows ?? []) {
      if (!r.cardId) {
        continue;
      }
      const e = m.get(r.cardId) ?? { total: 0, pours: 0, ml: 0, last: 0 };
      e.total += r.price;
      e.pours++;
      e.ml += r.ml;
      e.last = Math.max(e.last, r.at);
      m.set(r.cardId, e);
    }
    return m;
  }, [rows]);

  if (data === undefined) {
    return <Loading />;
  }
  if (data === null) {
    return <Empty text="Ainda não chegou nenhum dado do Wine Monitor." />;
  }
  const credit = data.cards.filter((c) => c.kind === "credit");
  const prepaid = credit.reduce((s, c) => s + c.balance, 0);
  const periodTotal = [...usage.values()].reduce((s, e) => s + e.total, 0);
  const used = (c: Card) => usage.get(c.cardId);
  const lastOf = (c: Card) => used(c)?.last ?? c.lastAt ?? 0;
  const s = q.trim().toLowerCase();
  const list = data.cards
    .filter((c) => matchesKind(c, kind))
    .filter((c) =>
      s
        ? [c.cardId, c.clientId, c.firstName, c.surname, c.email, c.label]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(s)
        : true
    )
    .sort((a, b) => {
      if (sort === "sales") {
        return (
          (used(b)?.total ?? 0) - (used(a)?.total ?? 0) ||
          Math.abs(b.balance) - Math.abs(a.balance)
        );
      }
      if (sort === "pours") {
        return (used(b)?.pours ?? 0) - (used(a)?.pours ?? 0);
      }
      if (sort === "balance") {
        return Math.abs(b.balance) - Math.abs(a.balance);
      }
      return lastOf(b) - lastOf(a);
    });
  const nameOf = (c: Card) =>
    [c.firstName, c.surname].filter(Boolean).join(" ") ||
    c.clientId ||
    c.cardId;
  const top = (
    sort === "sales" || sort === "pours" ? list.filter((c) => used(c)) : list
  ).slice(0, 7);
  const pocket: PocketPassItem[] = top.map((c, i) => {
    const u = used(c);
    return {
      id: c.cardId,
      name: nameOf(c),
      provider: [c.label, c.kind === "debit" ? "Débito" : "Pré-pago"]
        .filter(Boolean)
        .join(" · "),
      color: WINE_TONES[i % WINE_TONES.length] as string,
      icon: <VinomadMark />,
      stats: [
        {
          label: CARD_PERIODS.find((p) => p.id === period)?.label ?? "",
          value: fmt(u?.total ?? 0),
        },
        {
          label: "Doses",
          value: `${u?.pours ?? 0} · ${n((u?.ml ?? 0) / 1000)} L`,
        },
        {
          label: c.kind === "debit" ? "Conta" : "Saldo",
          value: fmt(c.balance),
        },
      ],
      secret: c.cardId,
    };
  });
  const pulledCard = data.cards.find((c) => c.cardId === pulled);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Pills items={CARD_PERIODS} onChange={setPeriod} value={period} />
        <Pills items={CARD_SORTS} onChange={setSort} value={sort} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,420px)_1fr] lg:items-start">
        <div className="space-y-3">
          {rows === undefined ? (
            <Loading />
          ) : pocket.length ? (
            <PocketPass
              items={pocket}
              label="Vinomad"
              labels={{ copy: "Copiar nº", copied: "Copiado ✓" }}
              leather="oxblood"
              mark={<VinomadMark className="pp-mark" />}
              onSelectedChange={setPulled}
              selected={
                pulled && pocket.some((p) => p.id === pulled) ? pulled : null
              }
              watermark={false}
            />
          ) : (
            <Empty text="Nenhum cartão usado neste período." />
          )}
          {pulledCard ? (
            <button
              className="w-full rounded-xl border bg-card px-4 py-2.5 font-medium text-sm hover:bg-muted/50"
              onClick={() => onCard(pulledCard.cardId)}
              type="button"
            >
              Ver tudo o que {nameOf(pulledCard)} consumiu →
            </button>
          ) : pocket.length ? (
            <p className="text-center text-muted-foreground text-xs">
              Puxe um cartão da carteira para ver o consumo · os {pocket.length}{" "}
              primeiros da ordem escolhida
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 self-start">
          <Tile
            hint={`${usage.size} cartões usados`}
            label={`Vendas · ${CARD_PERIODS.find((p) => p.id === period)?.label.toLowerCase()}`}
            value={fmt(periodTotal)}
          />
          <Tile
            hint={`${[...usage.values()].reduce((s2, e) => s2 + e.pours, 0)} doses`}
            label="Vinho servido"
            value={`${n([...usage.values()].reduce((s2, e) => s2 + e.ml, 0) / 1000)} L`}
          />
          <Tile
            hint="dinheiro já recebido, ainda não consumido"
            label="Saldo em cartões"
            value={fmt(prepaid)}
          />
          <Tile
            hint={dateText(data.updatedAt)}
            label="Atualizado"
            value={ago(data.updatedAt)}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Pills
          items={[
            { id: "all", label: "Todos" },
            { id: "balance", label: "Com saldo" },
            { id: "credit", label: "Pré-pagos" },
            { id: "debit", label: "Débito" },
          ]}
          onChange={setKind}
          value={kind}
        />
        <div className="min-w-56 flex-1">
          <Search
            onChange={setQ}
            placeholder="Buscar nº do cartão, cliente, mesa…"
            value={q}
          />
        </div>
      </div>
      <div className={cn(CARD, "overflow-x-auto p-0")}>
        <table className="w-full text-sm">
          <thead className="text-muted-foreground text-xs">
            <tr className="border-b text-left">
              <th className="px-4 py-2 font-medium">Cartão</th>
              <th className="px-2 py-2 font-medium">Cliente</th>
              <th className="px-2 py-2 text-right font-medium">Vendas</th>
              <th className="px-2 py-2 text-right font-medium">Doses</th>
              <th className="px-2 py-2 font-medium">Último uso</th>
              <th className="px-4 py-2 text-right font-medium">Saldo</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 400).map((c) => {
              const u = used(c);
              return (
                <tr
                  className={cn(
                    "cursor-pointer border-b last:border-0 hover:bg-muted/40",
                    !c.valid && "opacity-50"
                  )}
                  key={c.cardId}
                  onClick={() => onCard(c.cardId)}
                >
                  <td className="px-4 py-2 font-mono text-xs">
                    {c.cardId}
                    <span className="ml-2 font-sans text-[10px] text-muted-foreground">
                      {c.kind === "debit" ? "Débito" : "Pré-pago"}
                    </span>
                  </td>
                  <td className="px-2 py-2">
                    {[c.firstName, c.surname].filter(Boolean).join(" ") ||
                      c.clientId ||
                      "—"}
                    {c.label ? (
                      <span className="ml-2 rounded-full border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {c.label}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-2 py-2 text-right font-medium tabular-nums">
                    {u ? fmt(u.total) : "—"}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {u ? u.pours : "—"}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-muted-foreground">
                    {lastOf(c) ? dateText(lastOf(c)) : "—"}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {fmt(c.balance)}
                    {c.limit ? (
                      <span className="block text-muted-foreground text-xs">
                        limite {fmt(c.limit)}
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {list.length > 400 ? (
          <p className="px-4 py-2 text-muted-foreground text-xs">
            Mostrando 400 de {list.length}. Use a busca para achar um cartão.
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------- activity ------------------------------ */

function Activity() {
  const company = useCompany();
  const data = usePosQuery(api.winemonitor.activity, { company });
  const fmt = useMoney();
  if (data === undefined) {
    return <Loading />;
  }
  if (!data) {
    return <Empty text="Ainda não chegou nenhum dado do Wine Monitor." />;
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={cn(CARD, "p-0")}>
        <h3 className="border-b px-4 py-3 font-semibold">
          Recargas e acertos de cartão
        </h3>
        {data.credits.length ? (
          <ul className="divide-y text-sm">
            {data.credits.map((c) => (
              <li className="flex items-center gap-3 px-4 py-2" key={c.record}>
                <Icon
                  className="size-4 shrink-0 text-muted-foreground"
                  name="IconCreditCard1"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs">{c.cardId ?? "—"}</p>
                  <p className="text-muted-foreground text-xs">
                    {dateText(c.at)}
                    {c.source ? ` · ${c.source}` : ""} · {fmt(c.oldValue)} →{" "}
                    {fmt(c.newValue)}
                  </p>
                </div>
                <span
                  className={cn(
                    "font-medium tabular-nums",
                    c.diff >= 0 ? "text-emerald-600" : "text-destructive"
                  )}
                >
                  {c.diff >= 0 ? "+" : ""}
                  {fmt(c.diff)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-muted-foreground text-sm">
            Nada ainda.
          </p>
        )}
      </section>
      <section className={cn(CARD, "p-0")}>
        <h3 className="border-b px-4 py-3 font-semibold">
          Trocas e ajustes de garrafa
        </h3>
        {data.changes.length ? (
          <ul className="divide-y text-sm">
            {data.changes.map((c) => (
              <li
                className="flex items-center gap-3 px-4 py-2"
                key={`${c.kind}-${c.dispenser}-${c.position}-${c.at}`}
              >
                <Icon
                  className="size-4 shrink-0 text-muted-foreground"
                  name={c.kind === "change" ? "IconBottle" : "IconDrop"}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate">{c.wine}</p>
                  <p className="text-muted-foreground text-xs">
                    {dateText(c.at)} · {c.dispenser} #{c.position} ·{" "}
                    {c.kind === "change" ? "garrafa trocada" : "ajuste"}
                  </p>
                </div>
                <span className="whitespace-nowrap text-xs tabular-nums">
                  {c.oldMl} → {c.newMl} ml
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-muted-foreground text-sm">
            Nada ainda.
          </p>
        )}
      </section>
    </div>
  );
}

/* ------------------------------- card page ------------------------------ */

const CARD_RANGES: { id: "7d" | "30d" | "90d" | "all"; label: string }[] = [
  { id: "7d", label: "7 dias" },
  { id: "30d", label: "30 dias" },
  { id: "90d", label: "90 dias" },
  { id: "all", label: "Tudo" },
];
const CARD_FROM = { "7d": 7, "30d": 30, "90d": 90, all: 0 } as const;

/** One card: who it is, what it drank (by wine), and every pour and top-up. */
function CardPage({
  cardId,
  onClose,
}: {
  cardId: string;
  onClose: () => void;
}) {
  const company = useCompany();
  const fmt = useMoney();
  const [range, setRange] = useState<(typeof CARD_RANGES)[number]["id"]>("30d");
  const from = useMemo(
    () => (CARD_FROM[range] ? startOfDay(CARD_FROM[range] - 1) : 0),
    [range]
  );
  const hist = usePosQuery(api.winemonitor.cardHistory, {
    company,
    cardId,
    from,
  });
  const cards = usePosQuery(api.winemonitor.cards, { company }) as
    | { updatedAt: number; cards: Card[] }
    | null
    | undefined;
  const card = cards?.cards.find((c) => c.cardId === cardId);
  const pours = useMemo(() => hist?.pours ?? [], [hist]);
  const credits = useMemo(() => hist?.credits ?? [], [hist]);

  const byWine = useMemo(() => {
    const m = new Map<
      string,
      {
        wine: string;
        doses: Map<number, number>;
        ml: number;
        total: number;
        last: number;
      }
    >();
    for (const r of pours) {
      const k = r.sku ?? r.wine;
      const e = m.get(k) ?? {
        wine: r.wine,
        doses: new Map(),
        ml: 0,
        total: 0,
        last: 0,
      };
      e.doses.set(r.ml, (e.doses.get(r.ml) ?? 0) + 1);
      e.ml += r.ml;
      e.total += r.price;
      e.last = Math.max(e.last, r.at);
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [pours]);

  const timeline = useMemo(
    () =>
      [
        ...pours.map((p) => ({ kind: "pour" as const, at: p.at, p })),
        ...credits.map((c) => ({ kind: "credit" as const, at: c.at, c })),
      ].sort((a, b) => b.at - a.at),
    [pours, credits]
  );

  const spent = pours.reduce((s, r) => s + r.price, 0);
  const ml = pours.reduce((s, r) => s + r.ml, 0);
  const who =
    [card?.firstName, card?.surname].filter(Boolean).join(" ") ||
    card?.clientId ||
    "";

  return (
    <FullPage
      onClose={onClose}
      open
      subtitle={[
        card ? (card.kind === "debit" ? "Débito" : "Pré-pago") : null,
        who || null,
        card?.label ?? null,
      ]
        .filter(Boolean)
        .join(" · ")}
      title={`Cartão ${cardId}`}
    >
      <div className="mx-auto max-w-4xl space-y-4 p-4">
        <Pills items={CARD_RANGES} onChange={setRange} value={range} />
        {hist === undefined ? (
          <Loading />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label="Gasto no período" value={fmt(spent)} />
              <Tile
                hint={`${n(ml / 1000)} L`}
                label="Doses"
                value={String(pours.length)}
              />
              <Tile
                hint={card?.limit ? `limite ${fmt(card.limit)}` : undefined}
                label="Saldo agora"
                value={card ? fmt(card.balance) : "—"}
              />
              <Tile
                hint={
                  pours[0] && Date.now() - pours[0].at < 48 * 3_600_000
                    ? dateText(pours[0].at)
                    : undefined
                }
                label="Último uso"
                value={pours[0] ? ago(pours[0].at) : "—"}
              />
            </div>

            {pours.length ? (
              <section className="space-y-2">
                <p className="font-medium text-sm">Vinhos que consumiu</p>
                <div className={cn(CARD, "overflow-x-auto p-0")}>
                  <table className="w-full text-sm">
                    <thead className="text-muted-foreground text-xs">
                      <tr className="border-b text-left">
                        <th className="px-4 py-2 font-medium">Vinho</th>
                        <th className="px-2 py-2 font-medium">Doses</th>
                        <th className="px-2 py-2 text-right font-medium">ml</th>
                        <th className="px-2 py-2 font-medium">Última vez</th>
                        <th className="px-4 py-2 text-right font-medium">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {byWine.map((w) => (
                        <tr className="border-b last:border-0" key={w.wine}>
                          <td className="px-4 py-2">{w.wine}</td>
                          <td className="px-2 py-2 text-muted-foreground text-xs">
                            {[...w.doses.entries()]
                              .sort((a, b) => a[0] - b[0])
                              .map(([d, c]) => `${c}× ${d} ml`)
                              .join(" · ")}
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">
                            {n(w.ml)}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 text-muted-foreground">
                            {dateText(w.last)}
                          </td>
                          <td className="px-4 py-2 text-right font-medium tabular-nums">
                            {fmt(w.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
              <Empty text="Nenhuma dose deste cartão neste período." />
            )}

            {timeline.length ? (
              <section className="space-y-2">
                <p className="font-medium text-sm">Linha do tempo</p>
                <ul className="divide-y rounded-2xl border bg-card">
                  {timeline.slice(0, 600).map((e, i) =>
                    e.kind === "pour" ? (
                      <li
                        className="flex items-center gap-3 px-4 py-2 text-sm"
                        key={`p-${e.at}-${i}`}
                      >
                        <span className="w-28 shrink-0 text-muted-foreground text-xs tabular-nums">
                          {dateText(e.at)}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {e.p.wine}
                          <span className="ml-1.5 text-muted-foreground text-xs">
                            {e.p.ml} ml · {e.p.dispenser}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {fmt(e.p.price)}
                        </span>
                      </li>
                    ) : (
                      <li
                        className="flex items-center gap-3 bg-muted/30 px-4 py-2 text-sm"
                        key={`c-${e.at}-${i}`}
                      >
                        <span className="w-28 shrink-0 text-muted-foreground text-xs tabular-nums">
                          {dateText(e.at)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-muted-foreground">
                          {e.c.diff >= 0 ? "Recarga" : "Ajuste de saldo"}
                          {e.c.source ? ` · ${e.c.source}` : ""}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 font-medium tabular-nums",
                            e.c.diff >= 0
                              ? "text-emerald-600"
                              : "text-destructive"
                          )}
                        >
                          {e.c.diff >= 0 ? "+" : ""}
                          {fmt(e.c.diff)}
                        </span>
                      </li>
                    )
                  )}
                </ul>
                {timeline.length > 600 ? (
                  <p className="text-muted-foreground text-xs">
                    Mostrando 600 de {timeline.length}. Escolha um período
                    menor.
                  </p>
                ) : null}
              </section>
            ) : null}
          </>
        )}
      </div>
    </FullPage>
  );
}

/* ---------------------------------- view -------------------------------- */

export function WineMonitorView() {
  const [section, setSection] = useState<Section>("machines");
  const [card, setCard] = useState<string | null>(null);
  const staff = useCan()(["products", "stock"]);
  const sections = SECTIONS.filter(
    (s) => staff || !(s.id === "flyers" || s.id === "ai")
  );
  return (
    <div className="w-full space-y-4 p-3 sm:p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="max-w-full overflow-x-auto">
          <Pills items={sections} onChange={setSection} value={section} />
        </div>
        <p className="text-muted-foreground text-xs">
          Espelho do Wine Monitor (By The Glass), atualizado a cada 15 min ·
          somente leitura
        </p>
      </div>
      {section === "machines" ? <Machines /> : null}
      {section === "sales" ? <Sales onCard={setCard} /> : null}
      {section === "wines" ? <Wines /> : null}
      {section === "flyers" ? <FlyersSection /> : null}
      {section === "ai" ? <FlyerAiSettingsView /> : null}
      {section === "cards" ? <Cards onCard={setCard} /> : null}
      {section === "reader" ? <WmCardReader onCard={setCard} /> : null}
      {section === "activity" ? <Activity /> : null}
      {card ? <CardPage cardId={card} onClose={() => setCard(null)} /> : null}
    </div>
  );
}
