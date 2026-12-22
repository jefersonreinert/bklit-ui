"use client";

import { ConvexError } from "convex/values";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { HotkeyInput, Kbd } from "@/components/ui/hotkey-input";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  conflictOf,
  type Taken,
  takenIn,
  useHotkeyOverrides,
  useHotkeys,
} from "@/lib/hotkeys";
import { ICON_NAMES, Icon, type IconName } from "@/lib/icons";
import { navItems, navSections } from "@/lib/nav";
import { getSession, usePosQuery } from "@/lib/pos/store";
import { ALL_BARS } from "@/lib/scope";
import { convexClient } from "@/lib/sync/convex-client";
import { cn } from "@/lib/utils";
import { useVenueMap } from "@/lib/venues";

/**
 * Dashboard shortcuts: a clean row of outlined buttons (icon or logo) for
 * the modules each bar uses most, and a "+" at the end. Each can have a
 * keyboard shortcut that works on the Dashboard. Every bar has its own set
 * ("Todos os bares" too). Drag to reorder; the pencil edits.
 */

export interface Shortcut {
  id: Id<"shortcuts">;
  label: string;
  href: string;
  icon?: string;
  image?: string;
  color?: string;
  hotkey?: string;
}

interface Draft {
  id?: Id<"shortcuts">;
  label: string;
  href: string;
  external: boolean;
  icon?: string;
  image?: string;
  color?: string;
  hotkey?: string;
}

const COLORS = [
  "#c96442",
  "#e30613",
  "#7b1e2b",
  "#d97706",
  "#16a34a",
  "#0d9488",
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#737373",
];
const EXTERNAL = "__external__";
const IMAGE_SIZE = 128;

export function errText(e: unknown) {
  return e instanceof ConvexError ? String(e.data) : "Não foi possível salvar.";
}

export function call<T>(
  fn: (
    client: NonNullable<ReturnType<typeof convexClient>>,
    session: string | undefined
  ) => Promise<T>
) {
  const client = convexClient();
  if (!client) {
    return Promise.reject(new Error("Banco de dados não configurado."));
  }
  return fn(client, getSession() ?? undefined);
}

/** Reads a picture and fits it in a small square (no cropping). */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = IMAGE_SIZE;
      canvas.height = IMAGE_SIZE;
      const g = canvas.getContext("2d");
      if (!g) {
        reject(new Error("canvas"));
        return;
      }
      const scale = Math.min(IMAGE_SIZE / img.width, IMAGE_SIZE / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      g.drawImage(img, (IMAGE_SIZE - w) / 2, (IMAGE_SIZE - h) / 2, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

/** Keys already used on a bar's Dashboard (built-ins + its buttons). */
export function dashboardTaken(
  items: { id: string; label: string; hotkey?: string }[],
  overrides: Record<string, string[]>
): Taken[] {
  return takenIn(
    "dashboard",
    overrides,
    items.flatMap((s) =>
      s.hotkey ? [{ combo: s.hotkey, label: s.label, id: s.id }] : []
    )
  );
}

/* --------------------------------- tiles --------------------------------- */

/** The outlined button face: icon in its colour, or the uploaded logo. */
export function ShortcutFace({
  s,
  size = "md",
}: {
  s: Pick<Draft, "icon" | "image" | "color">;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center border-foreground/20 border-dotted transition-colors",
        size === "lg" && "size-20 rounded-3xl border-2",
        size === "md" && "size-14 rounded-2xl border-2",
        size === "sm" && "size-9 rounded-xl border-[1.5px]"
      )}
      style={{ color: s.color ?? undefined }}
    >
      {s.image ? (
        // biome-ignore lint/performance/noImgElement: small uploaded logo
        <img
          alt=""
          className={cn(
            "object-contain",
            size === "lg" && "size-12",
            size === "md" && "size-9",
            size === "sm" && "size-6"
          )}
          height={IMAGE_SIZE}
          src={s.image}
          width={IMAGE_SIZE}
        />
      ) : (
        <Icon
          className={cn(
            size === "lg" && "size-8",
            size === "md" && "size-6",
            size === "sm" && "size-4"
          )}
          name={(s.icon ?? "IconApps") as IconName}
        />
      )}
    </span>
  );
}

function Tile({
  s,
  dragging,
  onEdit,
  onDragStart,
  onDrop,
}: {
  s: Shortcut;
  dragging: boolean;
  onEdit: () => void;
  onDragStart: () => void;
  onDrop: () => void;
}) {
  const title = s.hotkey ? `${s.label} (${s.hotkey})` : s.label;
  const face = <ShortcutFace s={s} />;
  const faceClass =
    "flex rounded-2xl outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-brand [&>span]:hover:border-foreground/45";
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: drag to reorder; the editor moves too
    // biome-ignore lint/a11y/noStaticElementInteractions: drag to reorder; the editor moves too
    <div
      className={cn(
        "group relative flex w-16 flex-col items-center gap-1.5",
        dragging && "opacity-30"
      )}
      draggable
      onDragOver={(e) => e.preventDefault()}
      onDragStart={onDragStart}
      onDrop={onDrop}
    >
      {s.href.startsWith("https://") ? (
        <a
          aria-label={title}
          className={faceClass}
          href={s.href}
          rel="noopener"
          target="_blank"
          title={title}
        >
          {face}
        </a>
      ) : (
        <Link
          aria-label={title}
          className={faceClass}
          href={s.href}
          title={title}
        >
          {face}
        </Link>
      )}
      <span className="w-full truncate text-center text-[11px] text-muted-foreground leading-tight">
        {s.label}
      </span>
      <button
        aria-label={`Editar ${s.label}`}
        className="absolute -top-1.5 right-0 flex size-6 items-center justify-center rounded-full border bg-background text-muted-foreground opacity-0 shadow-sm transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        onClick={onEdit}
        type="button"
      >
        <Icon className="size-3" name="IconPencil" />
      </button>
    </div>
  );
}

/* ---------------------------------- row ---------------------------------- */

export function DashboardShortcuts({ venue }: { venue: string }) {
  const router = useRouter();
  const list = usePosQuery(api.shortcuts.list, { venue }) as
    | Shortcut[]
    | null
    | undefined;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [order, setOrder] = useState<Id<"shortcuts">[] | null>(null);
  const [dragId, setDragId] = useState<Id<"shortcuts"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = useMemo(() => {
    const all = list ?? [];
    if (!order) {
      return all;
    }
    const byId = new Map(all.map((s) => [s.id, s]));
    const sorted = order.flatMap((id) => byId.get(id) ?? []);
    return [...sorted, ...all.filter((s) => !order.includes(s.id))];
  }, [list, order]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the server list changes
  useEffect(() => setOrder(null), [list]);

  // Keyboard shortcuts of this bar's buttons (only while on the Dashboard,
  // and not while the editor is open)
  useHotkeys(
    draft
      ? []
      : items.flatMap((s) =>
          s.hotkey
            ? [
                {
                  combos: [s.hotkey],
                  run: () => {
                    if (s.href.startsWith("https://")) {
                      window.open(s.href, "_blank", "noopener");
                    } else {
                      router.push(s.href);
                    }
                  },
                },
              ]
            : []
        )
  );

  if (list === null) {
    return null;
  }

  const saveOrder = async (ids: Id<"shortcuts">[]) => {
    setOrder(ids);
    setError(null);
    try {
      await call((client, session) =>
        client.mutation(api.shortcuts.reorder, { session, venue, ids })
      );
    } catch (e) {
      setOrder(null);
      setError(errText(e));
    }
  };
  const move = (id: Id<"shortcuts">, dir: -1 | 1) => {
    const ids = items.map((s) => s.id);
    const from = ids.indexOf(id);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= ids.length) {
      return;
    }
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    saveOrder(ids);
  };
  const dropOn = (target: Id<"shortcuts">) => {
    const from = dragId;
    setDragId(null);
    if (!from || from === target) {
      return;
    }
    const ids = items.map((s) => s.id).filter((id) => id !== from);
    ids.splice(ids.indexOf(target), 0, from);
    saveOrder(ids);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-start gap-x-2 gap-y-3">
        {items.map((s) => (
          <Tile
            dragging={dragId === s.id}
            key={s.id}
            onDragStart={() => setDragId(s.id)}
            onDrop={() => dropOn(s.id)}
            onEdit={() =>
              setDraft({ ...s, external: s.href.startsWith("https://") })
            }
            s={s}
          />
        ))}
        <div className="flex w-16 flex-col items-center">
          <button
            aria-label="Adicionar atalho"
            className="flex size-14 items-center justify-center rounded-2xl border-2 border-foreground/20 border-dotted text-muted-foreground transition-colors hover:border-foreground/45 hover:text-foreground"
            onClick={() =>
              setDraft({
                label: "",
                href: "",
                external: false,
                color: COLORS[0],
              })
            }
            title="Adicionar atalho"
            type="button"
          >
            <Icon className="size-6" name="IconPlusLarge" />
          </button>
        </div>
      </div>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      {draft ? (
        <ShortcutEditor
          draft={draft}
          items={items}
          onClose={() => setDraft(null)}
          onMove={move}
          venue={venue}
        />
      ) : null}
    </div>
  );
}

/* --------------------------------- editor -------------------------------- */

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function ShortcutEditor({
  draft,
  items,
  venue,
  onClose,
  onMove,
}: {
  draft: Draft;
  items: Shortcut[];
  venue: string;
  onClose: () => void;
  onMove: (id: Id<"shortcuts">, dir: -1 | 1) => void;
}) {
  const venues = useVenueMap();
  const overrides = useHotkeyOverrides();
  const [d, setD] = useState<Draft>(draft);
  const [mode, setMode] = useState<"icon" | "image">(
    draft.image ? "image" : "icon"
  );
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const where =
    venue === ALL_BARS ? "Todos os bares" : (venues[venue]?.name ?? venue);
  const index = d.id ? items.findIndex((s) => s.id === d.id) : -1;
  const taken = dashboardTaken(items, overrides);
  const icons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? ICON_NAMES.filter((n) => n.toLowerCase().includes(q))
      : ICON_NAMES;
  }, [query]);

  const pickPage = (value: string) => {
    if (value === EXTERNAL) {
      setD((p) => ({ ...p, external: true, href: "https://" }));
      return;
    }
    const item = navItems.find((i) => i.href === value);
    setD((p) => ({
      ...p,
      external: false,
      href: value,
      // The page's name and icon the first time
      label: p.label || item?.label || "",
      icon: p.icon || item?.icon,
    }));
  };

  const upload = async (f: File | undefined) => {
    if (!f) {
      return;
    }
    try {
      const image = await shrinkImage(f);
      setD((p) => ({ ...p, image }));
      setMode("image");
    } catch {
      setError("Não foi possível ler essa imagem.");
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await call((client, session) =>
        client.mutation(api.shortcuts.save, {
          session,
          id: d.id,
          venue,
          label: d.label,
          href: d.href.trim(),
          icon: mode === "icon" ? (d.icon ?? "IconApps") : undefined,
          image: mode === "image" ? d.image : undefined,
          color: d.color,
          hotkey: d.hotkey,
        })
      );
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const id = d.id;
    if (!id) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await call((client, session) =>
        client.mutation(api.shortcuts.remove, { session, id })
      );
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const preview = {
    color: d.color,
    icon: mode === "icon" ? d.icon : undefined,
    image: mode === "image" ? d.image : undefined,
  };

  return (
    <Sheet onOpenChange={(open) => (open ? null : onClose())} open>
      <SheetContent className="w-full gap-0 p-0 sm:max-w-md md:w-[440px] md:max-w-[440px]">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="flex flex-col items-center gap-3 px-6 pt-10 pb-6 text-center">
            <ShortcutFace s={preview} size="lg" />
            <div className="flex flex-col items-center gap-1">
              <SheetTitle className="font-semibold text-base">
                {d.label || (d.id ? "Atalho" : "Novo atalho")}
              </SheetTitle>
              <SheetDescription className="text-xs">
                Dashboard · {where}
              </SheetDescription>
              {d.hotkey ? <Kbd className="mt-1" combo={d.hotkey} /> : null}
            </div>
          </div>

          <div className="flex flex-col gap-7 px-6 pb-6">
            <Section title="Abre">
              <SelectField
                className="w-full"
                onValueChange={pickPage}
                value={d.external ? EXTERNAL : d.href}
              >
                <option value="">Escolha um módulo…</option>
                {navSections().map((g) => (
                  <optgroup key={g.id} label={g.label}>
                    {g.items.map((i) => (
                      <option key={i.href} value={i.href}>
                        {i.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <optgroup label="Outro">
                  <option value={EXTERNAL}>Link externo (https://)</option>
                </optgroup>
              </SelectField>
              {d.external ? (
                <Input
                  aria-label="Link externo"
                  onChange={(e) =>
                    setD((p) => ({ ...p, href: e.target.value }))
                  }
                  placeholder="https://"
                  value={d.href}
                />
              ) : null}
            </Section>

            <Section title="Nome">
              <Input
                aria-label="Nome do atalho"
                maxLength={40}
                onChange={(e) => setD((p) => ({ ...p, label: e.target.value }))}
                placeholder="Ex.: Caixa, Estoque, Escala"
                value={d.label}
              />
            </Section>

            <Appearance
              d={d}
              file={file}
              icons={icons}
              mode={mode}
              query={query}
              setD={setD}
              setMode={setMode}
              setQuery={setQuery}
              upload={upload}
            />

            <Section
              aside={
                <Link
                  className="text-muted-foreground text-xs hover:text-foreground"
                  href="/configuracoes#atalhos-de-teclado"
                >
                  Todos os atalhos
                </Link>
              }
              title="Atalho de teclado"
            >
              <HotkeyInput
                check={(c) => conflictOf(c, taken, d.id ?? "")}
                onChange={(hotkey) => setD((p) => ({ ...p, hotkey }))}
                placeholder="Opcional · ex.: Alt + E"
                value={d.hotkey}
              />
              <p className="text-muted-foreground text-xs">
                Funciona na aba Dashboard deste bar.
              </p>
            </Section>

            {error ? <p className="text-destructive text-sm">{error}</p> : null}
          </div>
        </div>

        <EditorFooter
          busy={busy}
          canMoveLeft={index > 0}
          canMoveRight={index >= 0 && index < items.length - 1}
          canSave={Boolean(d.href && d.label.trim())}
          confirmDelete={confirmDelete}
          editing={Boolean(d.id)}
          onClose={onClose}
          onMove={(dir) => d.id && onMove(d.id, dir)}
          onRemove={remove}
          onSave={save}
        />
      </SheetContent>
    </Sheet>
  );
}

function Appearance({
  d,
  setD,
  mode,
  setMode,
  query,
  setQuery,
  icons,
  file,
  upload,
}: {
  d: Draft;
  setD: Dispatch<SetStateAction<Draft>>;
  mode: "icon" | "image";
  setMode: (m: "icon" | "image") => void;
  query: string;
  setQuery: (q: string) => void;
  icons: IconName[];
  file: RefObject<HTMLInputElement | null>;
  upload: (f: File | undefined) => void;
}) {
  return (
    <Section
      aside={
        <div className="flex rounded-lg bg-muted p-0.5 text-xs">
          {(["icon", "image"] as const).map((m) => (
            <button
              className={cn(
                "rounded-md px-2.5 py-1 transition-colors",
                mode === m
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground"
              )}
              key={m}
              onClick={() => setMode(m)}
              type="button"
            >
              {m === "icon" ? "Ícone" : "Foto / logo"}
            </button>
          ))}
        </div>
      }
      title="Visual"
    >
      {mode === "icon" ? (
        <IconPicker
          d={d}
          icons={icons}
          query={query}
          setD={setD}
          setQuery={setQuery}
        />
      ) : (
        <>
          <input
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(e) => upload(e.target.files?.[0])}
            ref={file}
            type="file"
          />
          <button
            className="flex flex-col items-center gap-2 rounded-2xl border-2 border-foreground/15 border-dashed px-4 py-6 text-muted-foreground transition-colors hover:border-foreground/35 hover:text-foreground"
            onClick={() => file.current?.click()}
            type="button"
          >
            <Icon className="size-6" name="IconCloudUpload" />
            <span className="text-sm">
              {d.image ? "Trocar foto ou logo" : "Enviar foto ou logo"}
            </span>
            <span className="text-xs">PNG, JPG, WEBP ou SVG</span>
          </button>
          {d.image ? (
            <button
              className="self-start text-muted-foreground text-xs hover:text-foreground"
              onClick={() => setD((p) => ({ ...p, image: undefined }))}
              type="button"
            >
              Remover imagem
            </button>
          ) : null}
        </>
      )}
    </Section>
  );
}

function IconPicker({
  d,
  setD,
  query,
  setQuery,
  icons,
}: {
  d: Draft;
  setD: Dispatch<SetStateAction<Draft>>;
  query: string;
  setQuery: (q: string) => void;
  icons: IconName[];
}) {
  return (
    <>
      <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-2.5">
        <Icon className="size-4 text-muted-foreground" name="IconSearchMenu" />
        <input
          aria-label="Buscar ícone"
          className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar ícone (beer, chart, people…)"
          value={query}
        />
      </div>
      <div className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-0.5 overflow-y-auto">
        {icons.map((n) => (
          <button
            aria-label={n.slice(4)}
            className={cn(
              "flex h-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              d.icon === n &&
                "bg-foreground text-background hover:bg-foreground hover:text-background"
            )}
            key={n}
            onClick={() => setD((p) => ({ ...p, icon: n }))}
            title={n.slice(4)}
            type="button"
          >
            <Icon className="size-[18px]" name={n} />
          </button>
        ))}
        {icons.length === 0 ? (
          <p className="col-span-full py-6 text-center text-muted-foreground text-xs">
            Nenhum ícone com esse nome.
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {COLORS.map((c) => (
          <button
            aria-label={`Cor ${c}`}
            className={cn(
              "size-6 rounded-full ring-offset-2 ring-offset-background transition-transform hover:scale-110",
              d.color === c && "ring-2 ring-foreground"
            )}
            key={c}
            onClick={() => setD((p) => ({ ...p, color: c }))}
            style={{ background: c }}
            type="button"
          />
        ))}
        <label
          className="relative flex size-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed text-muted-foreground"
          title="Outra cor"
        >
          <Icon className="size-3" name="IconPlusSmall" />
          <input
            aria-label="Outra cor"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => setD((p) => ({ ...p, color: e.target.value }))}
            type="color"
            value={d.color ?? COLORS[0]}
          />
        </label>
      </div>
    </>
  );
}

function EditorFooter({
  editing,
  busy,
  confirmDelete,
  canMoveLeft,
  canMoveRight,
  canSave,
  onRemove,
  onMove,
  onClose,
  onSave,
}: {
  editing: boolean;
  busy: boolean;
  confirmDelete: boolean;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  canSave: boolean;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <div className="flex items-center gap-1 border-t px-4 py-3">
      {editing ? (
        <>
          <Button
            aria-label={confirmDelete ? "Confirmar remoção" : "Remover"}
            disabled={busy}
            onClick={onRemove}
            size={confirmDelete ? "sm" : "icon-sm"}
            variant={confirmDelete ? "destructive" : "ghost"}
          >
            <Icon className="size-4" name="IconTrashCan" />
            {confirmDelete ? "Remover?" : null}
          </Button>
          <Button
            aria-label="Mover para a esquerda"
            disabled={!canMoveLeft}
            onClick={() => onMove(-1)}
            size="icon-sm"
            variant="ghost"
          >
            <Icon className="size-4" name="IconChevronLeft" />
          </Button>
          <Button
            aria-label="Mover para a direita"
            disabled={!canMoveRight}
            onClick={() => onMove(1)}
            size="icon-sm"
            variant="ghost"
          >
            <Icon className="size-4" name="IconChevronRight" />
          </Button>
        </>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        <Button onClick={onClose} size="sm" variant="ghost">
          Cancelar
        </Button>
        <Button disabled={busy || !canSave} onClick={onSave} size="sm">
          {busy ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </div>
  );
}
