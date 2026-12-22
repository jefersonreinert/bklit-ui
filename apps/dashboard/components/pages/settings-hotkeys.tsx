"use client";

import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { HotkeyInput, Kbd } from "@/components/ui/hotkey-input";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  combosOf,
  conflictOf,
  customTaken,
  type Taken,
  takenIn,
  useCustomHotkeys,
  useHotkeyOverrides,
} from "@/lib/hotkeys";
import {
  type Combo,
  CUSTOM_KINDS,
  customActionId,
  HOTKEY_ACTIONS,
  HOTKEY_GESTURES,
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

export function Row({
  title,
  hint,
  lead,
  children,
}: {
  title: string;
  hint?: string;
  lead?: ReactNode;
  children: ReactNode;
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
  extra,
}: {
  action: HotkeyAction;
  overrides: Record<string, Combo[]>;
  extra: Taken[];
}) {
  const [error, setError] = useState<string | null>(null);
  const combos = combosOf(action.id, overrides);
  const changed = action.id in overrides;
  const taken = takenIn(action.scope, overrides, extra);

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

const GROUP_TITLE =
  "pb-1 font-medium text-muted-foreground text-xs uppercase tracking-wider";

/** Every command of a scope (and its mouse gestures), by group. */
export function BuiltInScope({
  scope,
  q,
  header = true,
}: {
  scope: string;
  q: string;
  header?: boolean;
}) {
  const overrides = useHotkeyOverrides();
  const custom = useCustomHotkeys(scope);
  const extra = customTaken(custom);
  const actions = HOTKEY_ACTIONS.filter(
    (a) =>
      a.scope === scope &&
      matches(q, a.label, a.group, ...combosOf(a.id, overrides))
  );
  const gestures = HOTKEY_GESTURES.filter(
    (g) => g.scope === scope && matches(q, g.label, g.group, g.keys)
  );
  const groups = [
    ...new Set([
      ...actions.map((a) => a.group),
      ...gestures.map((g) => g.group),
    ]),
  ];
  return (
    <section className="flex flex-col gap-3">
      {header ? <ScopeHeader id={scope} /> : null}
      <CustomScope q={q} scope={scope} />
      {groups.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nenhum atalho com essa busca.
        </p>
      ) : null}
      <div className={cn("grid gap-x-8 gap-y-4", header && "xl:grid-cols-2")}>
        {groups.map((g) => (
          <div className="flex flex-col" key={g}>
            <p className={GROUP_TITLE}>{g}</p>
            {actions
              .filter((a) => a.group === g)
              .map((a) => (
                <ActionRow
                  action={a}
                  extra={extra}
                  key={a.id}
                  overrides={overrides}
                />
              ))}
            {gestures
              .filter((x) => x.group === g)
              .map((x) => (
                <Row hint="Gesto fixo" key={x.label} title={x.label}>
                  <span className="rounded-md border border-dashed px-2 py-1 text-muted-foreground text-xs">
                    {x.keys}
                  </span>
                </Row>
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------- created -------------------------------- */

/** Drawing tools (from the "charts.tool.*" commands). */
const CHART_TOOLS = HOTKEY_ACTIONS.filter((a) =>
  a.id.startsWith("charts.tool.")
).map((a) => ({ id: a.id.slice("charts.tool.".length), label: a.label }));

interface CustomDraft {
  id?: string;
  kind: string;
  value: string;
  label: string;
  combo?: Combo;
}

function describe(h: { kind: string; value: string }) {
  if (h.kind === "symbol") {
    return `Abre ${h.value}`;
  }
  if (h.kind === "interval") {
    return `Intervalo ${h.value}`;
  }
  const tool = CHART_TOOLS.find((t) => t.id === h.value);
  return `Ferramenta: ${tool?.label ?? h.value}`;
}

function autoLabel(kind: string, value: string) {
  if (!value.trim()) {
    return "";
  }
  return describe({ kind, value: value.trim() });
}

function CustomForm({
  scope,
  draft,
  taken,
  onDone,
}: {
  scope: string;
  draft: CustomDraft;
  taken: Taken[];
  onDone: () => void;
}) {
  const kinds = CUSTOM_KINDS[scope] ?? [];
  const [d, setD] = useState<CustomDraft>(draft);
  const [named, setNamed] = useState(Boolean(draft.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = kinds.find((k) => k.id === d.kind);
  const selfId = d.id ? customActionId(d.id) : "";

  const set = (patch: Partial<CustomDraft>) =>
    setD((p) => {
      const next = { ...p, ...patch };
      return named
        ? next
        : { ...next, label: autoLabel(next.kind, next.value) };
    });

  const save = async () => {
    if (!d.combo) {
      setError("Escolha as teclas do atalho.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await call((client, session) =>
        client.mutation(api.hotkeys.saveCustom, {
          session,
          id: d.id as Id<"customHotkeys"> | undefined,
          scope,
          kind: d.kind,
          value: d.value,
          label: d.label || autoLabel(d.kind, d.value),
          combo: d.combo ?? "",
        })
      );
      onDone();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-dashed p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          aria-label="O que o atalho faz"
          className="w-full"
          onValueChange={(kindId) => set({ kind: kindId, value: "" })}
          value={d.kind}
        >
          {kinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </SelectField>
        {d.kind === "tool" ? (
          <SelectField
            aria-label="Ferramenta"
            className="w-full"
            onValueChange={(value) => set({ value })}
            value={d.value}
          >
            <option value="">Escolha a ferramenta…</option>
            {CHART_TOOLS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </SelectField>
        ) : (
          <Input
            aria-label={kind?.label ?? "Valor"}
            maxLength={40}
            onChange={(e) =>
              set({
                value:
                  d.kind === "symbol"
                    ? e.target.value.toUpperCase()
                    : e.target.value,
              })
            }
            placeholder={kind?.hint}
            value={d.value}
          />
        )}
        <Input
          aria-label="Nome do atalho"
          maxLength={60}
          onChange={(e) => {
            setNamed(true);
            setD((p) => ({ ...p, label: e.target.value }));
          }}
          placeholder="Nome (automático)"
          value={d.label}
        />
        <HotkeyInput
          check={(c) => conflictOf(c, taken, selfId)}
          onChange={(combo) => setD((p) => ({ ...p, combo }))}
          placeholder="Teclas do atalho"
          value={d.combo}
        />
      </div>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onDone} size="sm" variant="ghost">
          Cancelar
        </Button>
        <Button disabled={busy || !d.value.trim()} onClick={save} size="sm">
          {busy ? "Salvando…" : "Salvar atalho"}
        </Button>
      </div>
    </div>
  );
}

/** Shortcuts the team created for a scope: create, edit, delete. */
function CustomScope({ scope, q }: { scope: string; q: string }) {
  const kinds = CUSTOM_KINDS[scope];
  const overrides = useHotkeyOverrides();
  const rows = useCustomHotkeys(scope);
  const [editing, setEditing] = useState<CustomDraft | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!kinds) {
    return null;
  }
  const taken = takenIn(scope, overrides, customTaken(rows));
  const shown = rows.filter((r) =>
    matches(q, r.label, r.combo, r.value, "criados")
  );

  const remove = async (id: string) => {
    if (confirm !== id) {
      setConfirm(id);
      return;
    }
    setError(null);
    try {
      await call((client, session) =>
        client.mutation(api.hotkeys.removeCustom, {
          session,
          id: id as Id<"customHotkeys">,
        })
      );
    } catch (e) {
      setError(errText(e));
    }
    setConfirm(null);
  };

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-2 pb-1">
        <p className={GROUP_TITLE}>Criados por você</p>
        {editing ? null : (
          <Button
            onClick={() =>
              setEditing({ kind: kinds[0]?.id ?? "", value: "", label: "" })
            }
            size="sm"
            variant="outline"
          >
            <Icon className="size-4" name="IconPlusSmall" />
            Criar atalho
          </Button>
        )}
      </div>
      {editing && !editing.id ? (
        <CustomForm
          draft={editing}
          onDone={() => setEditing(null)}
          scope={scope}
          taken={taken}
        />
      ) : null}
      {shown.length === 0 && !editing ? (
        <p className="py-2 text-muted-foreground text-xs">
          Crie atalhos para abrir um símbolo, trocar o intervalo ou escolher uma
          ferramenta.
        </p>
      ) : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      {shown.map((r) =>
        editing?.id === r.id ? (
          <CustomForm
            draft={editing}
            key={r.id}
            onDone={() => setEditing(null)}
            scope={scope}
            taken={taken}
          />
        ) : (
          <Row hint={describe(r)} key={r.id} title={r.label}>
            <Kbd combo={r.combo} />
            <button
              aria-label={`Editar ${r.label}`}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => setEditing({ ...r })}
              type="button"
            >
              <Icon className="size-4" name="IconPencil" />
            </button>
            <button
              aria-label={
                confirm === r.id ? "Confirmar exclusão" : `Excluir ${r.label}`
              }
              className={cn(
                "rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground",
                confirm === r.id &&
                  "bg-destructive/10 px-2 text-destructive text-xs"
              )}
              onClick={() => remove(r.id)}
              type="button"
            >
              {confirm === r.id ? (
                "Excluir?"
              ) : (
                <Icon className="size-4" name="IconTrashCan" />
              )}
            </button>
          </Row>
        )
      )}
    </div>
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
