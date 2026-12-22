"use client";

import Link from "next/link";
import { useState } from "react";
import { HotkeyInput, Kbd } from "@/components/ui/hotkey-input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  combosOf,
  conflictOf,
  takenIn,
  useHotkeyOverrides,
} from "@/lib/hotkeys";
import {
  type Combo,
  HOTKEY_ACTIONS,
  HOTKEY_SCOPES,
  type HotkeyAction,
  RESERVED,
} from "@/lib/hotkeys-core";
import { Icon } from "@/lib/icons";
import { usePosQuery } from "@/lib/pos/store";
import { ALL_BARS } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { useVenueMap } from "@/lib/venues";
import {
  call,
  dashboardTaken,
  errText,
  ShortcutFace,
} from "./dashboard-shortcuts";

/**
 * Configurações → Atalhos de teclado: every shortcut of the app, by scope
 * (Dashboard, Gráficos…), searchable and editable. A scope works only on its
 * page, so the same keys can be used in different scopes; inside a scope
 * each combination is used once, and never one the app keeps for itself.
 */

interface ShortcutRow {
  id: Id<"shortcuts">;
  venue: string;
  label: string;
  href: string;
  icon?: string;
  image?: string;
  color?: string;
  hotkey?: string;
}

const matches = (q: string, ...texts: (string | undefined)[]) =>
  !q || texts.some((t) => t?.toLowerCase().includes(q));

function Row({
  title,
  hint,
  lead,
  children,
}: {
  title: string;
  hint?: string;
  lead?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b py-2.5 last:border-b-0">
      {lead}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{title}</span>
        {hint ? (
          <span className="truncate text-muted-foreground text-xs">{hint}</span>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function ScopeHeader({ id }: { id: string }) {
  const s = HOTKEY_SCOPES.find((x) => x.id === id);
  if (!s) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-semibold text-base">{s.label}</h3>
      <Link
        className="text-muted-foreground text-xs hover:text-foreground"
        href={s.path}
      >
        {s.where} →
      </Link>
    </div>
  );
}

/* ------------------------------- dashboard ------------------------------- */

function DashboardScope({ q }: { q: string }) {
  const rows = usePosQuery(api.shortcuts.listAll, {}) as
    | ShortcutRow[]
    | null
    | undefined;
  const venues = useVenueMap();
  const overrides = useHotkeyOverrides();
  const [error, setError] = useState<string | null>(null);

  const byVenue = new Map<string, ShortcutRow[]>();
  for (const r of rows ?? []) {
    byVenue.set(r.venue, [...(byVenue.get(r.venue) ?? []), r]);
  }
  const name = (v: string) =>
    v === ALL_BARS ? "Todos os bares" : (venues[v]?.name ?? v);

  const setHotkey = async (id: Id<"shortcuts">, hotkey?: Combo) => {
    setError(null);
    try {
      await call((client, session) =>
        client.mutation(api.shortcuts.setHotkey, { session, id, hotkey })
      );
    } catch (e) {
      setError(errText(e));
    }
  };

  const groups = [...byVenue.entries()]
    .map(([venue, list]) => ({
      venue,
      list: list.filter((s) =>
        matches(q, s.label, s.hotkey, name(venue), "dashboard")
      ),
      all: list,
    }))
    .filter((g) => g.list.length > 0);

  return (
    <section className="flex flex-col gap-3">
      <ScopeHeader id="dashboard" />
      {rows === undefined ? (
        <p className="text-muted-foreground text-sm">Carregando…</p>
      ) : null}
      {rows && groups.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {q
            ? "Nenhum atalho do Dashboard com essa busca."
            : "Nenhum botão no Dashboard ainda. Use o + no Dashboard de cada bar."}
        </p>
      ) : null}
      {error ? <p className="text-destructive text-sm">{error}</p> : null}
      <div className="grid gap-x-8 gap-y-4 xl:grid-cols-2">
        {groups.map((g) => {
          const taken = dashboardTaken(g.all, overrides);
          return (
            <div className="flex flex-col" key={g.venue}>
              <p className="pb-1 font-medium text-muted-foreground text-xs uppercase tracking-wider">
                {name(g.venue)}
              </p>
              {g.list.map((s) => (
                <Row
                  hint={s.href}
                  key={s.id}
                  lead={<ShortcutFace s={s} size="sm" />}
                  title={s.label}
                >
                  <HotkeyInput
                    check={(c) => conflictOf(c, taken, s.id)}
                    onChange={(c) => setHotkey(s.id, c)}
                    value={s.hotkey}
                  />
                </Row>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------- built-ins ------------------------------- */

function ActionRow({
  action,
  overrides,
}: {
  action: HotkeyAction;
  overrides: Record<string, Combo[]>;
}) {
  const [error, setError] = useState<string | null>(null);
  const combos = combosOf(action.id, overrides);
  const changed = action.id in overrides;
  const taken = takenIn(action.scope, overrides);

  const save = async (next: Combo[] | null) => {
    setError(null);
    try {
      await call((client, session) =>
        client.mutation(api.hotkeys.set, {
          session,
          action: action.id,
          combos: next,
        })
      );
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <Row hint={error ?? undefined} title={action.label}>
      <div className="flex flex-wrap items-center gap-1.5">
        {combos.length > 1 ? (
          <span className="flex flex-wrap items-center gap-1.5">
            {combos.slice(1).map((c) => (
              <span className="flex items-center gap-1.5" key={c}>
                <Kbd combo={c} />
                <span className="text-muted-foreground text-xs">ou</span>
              </span>
            ))}
          </span>
        ) : null}
        <HotkeyInput
          check={(c) => conflictOf(c, taken, action.id, action.defaults)}
          onChange={(c) => save(c ? [c] : [])}
          placeholder="Sem atalho"
          value={combos[0]}
        />
        {changed ? (
          <button
            className="rounded-md px-1.5 py-1 text-muted-foreground text-xs hover:text-foreground"
            onClick={() => save(null)}
            title="Voltar ao padrão"
            type="button"
          >
            Padrão
          </button>
        ) : null}
      </div>
    </Row>
  );
}

function BuiltInScope({ scope, q }: { scope: string; q: string }) {
  const overrides = useHotkeyOverrides();
  const actions = HOTKEY_ACTIONS.filter(
    (a) =>
      a.scope === scope &&
      matches(q, a.label, a.group, ...combosOf(a.id, overrides))
  );
  if (actions.length === 0) {
    return null;
  }
  const groups = [...new Set(actions.map((a) => a.group))];
  return (
    <section className="flex flex-col gap-3">
      <ScopeHeader id={scope} />
      <div className="grid gap-x-8 gap-y-4 xl:grid-cols-2">
        {groups.map((g) => (
          <div className="flex flex-col" key={g}>
            <p className="pb-1 font-medium text-muted-foreground text-xs uppercase tracking-wider">
              {g}
            </p>
            {actions
              .filter((a) => a.group === g)
              .map((a) => (
                <ActionRow action={a} key={a.id} overrides={overrides} />
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/* --------------------------------- card ---------------------------------- */

export function HotkeysCard() {
  const [query, setQuery] = useState("");
  const [showReserved, setShowReserved] = useState(false);
  const q = query.trim().toLowerCase();

  return (
    <section
      className="flex scroll-mt-6 flex-col gap-6 rounded-2xl border bg-card p-4 sm:p-6"
      id="atalhos-de-teclado"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-semibold text-lg">
            <Icon className="size-5" name="IconLightning" />
            Atalhos de teclado
          </h2>
          <p className="text-muted-foreground text-sm">
            Cada área tem os seus: um atalho só funciona na aba dele, então não
            há conflito entre áreas. Clique num atalho e pressione as teclas.
          </p>
        </div>
        <div className="flex w-full items-center gap-2 rounded-lg border px-2.5 sm:w-72">
          <Icon
            className="size-4 text-muted-foreground"
            name="IconSearchMenu"
          />
          <input
            aria-label="Buscar atalho"
            className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar atalho"
            value={query}
          />
        </div>
      </div>

      <DashboardScope q={q} />
      {HOTKEY_SCOPES.filter((s) => s.id !== "dashboard").map((s) => (
        <BuiltInScope key={s.id} q={q} scope={s.id} />
      ))}

      <div className="flex flex-col gap-2 border-t pt-4">
        <button
          aria-expanded={showReserved}
          className="flex items-center gap-1 self-start text-muted-foreground text-sm hover:text-foreground"
          onClick={() => setShowReserved((x) => !x)}
          type="button"
        >
          <Icon
            className={cn(
              "size-4 transition-transform",
              showReserved ? "" : "-rotate-90"
            )}
            name="IconChevronDownSmall"
          />
          Reservados pelo app e pelo navegador
        </button>
        {showReserved ? (
          <div className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
            {Object.entries(RESERVED).map(([combo, why]) => (
              <div
                className="flex items-center justify-between gap-3 border-b py-2 text-sm"
                key={combo}
              >
                <span className="text-muted-foreground">{why}</span>
                <Kbd combo={combo} />
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
