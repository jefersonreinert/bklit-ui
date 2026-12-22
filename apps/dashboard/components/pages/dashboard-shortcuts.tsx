"use client";

import { ConvexError } from "convex/values";
import Link from "next/link";
import { type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ICON_NAMES, Icon, type IconName } from "@/lib/icons";
import { navItems, navSections } from "@/lib/nav";
import { getSession, usePosQuery } from "@/lib/pos/store";
import { ALL_BARS } from "@/lib/scope";
import { convexClient } from "@/lib/sync/convex-client";
import { cn } from "@/lib/utils";
import { useVenueMap } from "@/lib/venues";

/**
 * Dashboard shortcuts: buttons for the modules each bar uses most, with an
 * icon or an uploaded logo. Add, edit, move (drag or arrows) and remove.
 * Each bar has its own set; "Todos os bares" has one too.
 */

interface Shortcut {
  id: Id<"shortcuts">;
  label: string;
  href: string;
  icon?: string;
  image?: string;
  color?: string;
}

interface Draft {
  id?: Id<"shortcuts">;
  label: string;
  href: string;
  external: boolean;
  icon?: string;
  image?: string;
  color?: string;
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
  "#525252",
];
const EXTERNAL = "__external__";
const IMAGE_SIZE = 128;
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

function errText(e: unknown) {
  return e instanceof ConvexError ? String(e.data) : "Não foi possível salvar.";
}

function call<T>(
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

/** Reads a picture and shrinks it to a small square (cover), as a data URL. */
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
      // Fit the whole logo inside the square (no cropping)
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

/* --------------------------------- tiles --------------------------------- */

function TileFace({
  s,
  size = "md",
}: {
  s: Pick<Draft, "icon" | "image" | "color" | "label">;
  size?: "md" | "lg";
}) {
  const color = s.color ?? "#c96442";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-2xl ring-1 ring-foreground/10 transition-transform group-hover:scale-105",
        size === "lg" ? "size-20" : "size-14",
        s.image ? "bg-white p-1.5" : ""
      )}
      style={s.image ? undefined : { background: `${color}1f`, color }}
    >
      {s.image ? (
        // biome-ignore lint/performance/noImgElement: small uploaded logo
        <img
          alt=""
          className="max-h-full max-w-full object-contain"
          height={IMAGE_SIZE}
          src={s.image}
          width={IMAGE_SIZE}
        />
      ) : (
        <Icon
          className={size === "lg" ? "size-9" : "size-7"}
          name={(s.icon ?? "IconApps") as IconName}
        />
      )}
    </span>
  );
}

function ShortcutTile({ s }: { s: Shortcut }) {
  const body = (
    <>
      <TileFace s={s} />
      <span className="line-clamp-2 w-full text-center text-xs leading-tight">
        {s.label}
      </span>
    </>
  );
  const className =
    "group flex min-w-0 flex-col items-center gap-2 rounded-2xl p-2 transition-colors hover:bg-muted/60";
  if (s.href.startsWith("https://")) {
    return (
      <a className={className} href={s.href} rel="noopener" target="_blank">
        {body}
      </a>
    );
  }
  return (
    <Link className={className} href={s.href}>
      {body}
    </Link>
  );
}

function EditTile({
  s,
  first,
  last,
  dragging,
  onMove,
  onEdit,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  s: Shortcut;
  first: boolean;
  last: boolean;
  dragging: boolean;
  onMove: (dir: -1 | 1) => void;
  onEdit: () => void;
  onDragStart: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: () => void;
}) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: drag to reorder; arrows do the same by keyboard
    // biome-ignore lint/a11y/noStaticElementInteractions: drag to reorder; arrows do the same by keyboard
    <div
      className={cn(
        "relative flex min-w-0 cursor-grab flex-col items-center gap-2 rounded-2xl border border-dashed p-2 active:cursor-grabbing",
        dragging && "opacity-40"
      )}
      draggable
      onDragOver={onDragOver}
      onDragStart={onDragStart}
      onDrop={onDrop}
    >
      <button
        aria-label={`Editar ${s.label}`}
        className="flex flex-col items-center gap-2"
        onClick={onEdit}
        type="button"
      >
        <TileFace s={s} />
        <span className="line-clamp-2 w-full text-center text-xs leading-tight">
          {s.label}
        </span>
      </button>
      <span className="flex items-center gap-0.5">
        <button
          aria-label="Mover para a esquerda"
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"
          disabled={first}
          onClick={() => onMove(-1)}
          type="button"
        >
          <Icon className="size-3.5" name="IconChevronLeft" />
        </button>
        <button
          aria-label={`Editar ${s.label}`}
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
          onClick={onEdit}
          type="button"
        >
          <Icon className="size-3.5" name="IconPencil" />
        </button>
        <button
          aria-label="Mover para a direita"
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-30"
          disabled={last}
          onClick={() => onMove(1)}
          type="button"
        >
          <Icon className="size-3.5" name="IconChevronRight" />
        </button>
      </span>
    </div>
  );
}

/* ---------------------------------- bar ---------------------------------- */

export function DashboardShortcuts({ venue }: { venue: string }) {
  const list = usePosQuery(api.shortcuts.list, { venue }) as
    | Shortcut[]
    | null
    | undefined;
  const venues = useVenueMap();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [order, setOrder] = useState<Id<"shortcuts">[] | null>(null);
  const [dragId, setDragId] = useState<Id<"shortcuts"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A local order while a move is being saved (no jump back)
  const items = useMemo(() => {
    const all = list ?? [];
    if (!order) {
      return all;
    }
    const byId = new Map(all.map((s) => [s.id, s]));
    const sorted = order.flatMap((id) => byId.get(id) ?? []);
    const rest = all.filter((s) => !order.includes(s.id));
    return [...sorted, ...rest];
  }, [list, order]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the server list changes
  useEffect(() => setOrder(null), [list]);

  if (list === null) {
    return null;
  }
  const where =
    venue === ALL_BARS ? "Todos os bares" : (venues[venue]?.name ?? venue);

  const saveOrder = async (ids: Id<"shortcuts">[]) => {
    setOrder(ids);
    try {
      await call((client, session) =>
        client.mutation(api.shortcuts.reorder, { session, venue, ids })
      );
    } catch (e) {
      setOrder(null);
      setError(errText(e));
    }
  };
  const move = (index: number, dir: -1 | 1) => {
    const ids = items.map((s) => s.id);
    const to = index + dir;
    if (to < 0 || to >= ids.length) {
      return;
    }
    const here = ids[index];
    const there = ids[to];
    if (!(here && there)) {
      return;
    }
    ids[index] = there;
    ids[to] = here;
    saveOrder(ids);
  };
  const dropOn = (target: Id<"shortcuts">) => {
    if (!dragId || dragId === target) {
      setDragId(null);
      return;
    }
    const ids = items.map((s) => s.id).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(target), 0, dragId);
    setDragId(null);
    saveOrder(ids);
  };
  const add = () =>
    setDraft({ label: "", href: "", external: false, color: COLORS[0] });

  if (list !== undefined && items.length === 0 && !editing) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <Icon className="size-5" name="IconApps" />
          </span>
          <div className="min-w-0">
            <p className="font-medium text-sm">Atalhos · {where}</p>
            <p className="text-muted-foreground text-xs">
              Botões para os módulos que você mais usa neste bar, com ícone ou
              logo.
            </p>
          </div>
        </div>
        <Button onClick={add} size="sm" variant="outline">
          <Icon className="size-4" name="IconPlusSmall" />
          Adicionar atalho
        </Button>
        {draft ? (
          <ShortcutEditor
            draft={draft}
            onClose={() => setDraft(null)}
            venue={venue}
          />
        ) : null}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-2 rounded-2xl border bg-card p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-sm">
          Atalhos{" "}
          <span className="font-normal text-muted-foreground">· {where}</span>
        </p>
        <div className="flex items-center gap-1">
          {editing ? (
            <Button onClick={add} size="sm" variant="outline">
              <Icon className="size-4" name="IconPlusSmall" />
              Adicionar
            </Button>
          ) : null}
          <Button
            onClick={() => setEditing((x) => !x)}
            size="sm"
            variant={editing ? "default" : "ghost"}
          >
            <Icon
              className="size-4"
              name={editing ? "IconCheckmark2Small" : "IconPencil"}
            />
            {editing ? "Pronto" : "Editar"}
          </Button>
        </div>
      </div>
      {editing ? (
        <p className="text-muted-foreground text-xs">
          Arraste para mudar a ordem (ou use as setas). Toque num atalho para
          editar ou remover.
        </p>
      ) : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 2xl:grid-cols-12">
        {items.map((s, i) =>
          editing ? (
            <EditTile
              dragging={dragId === s.id}
              first={i === 0}
              key={s.id}
              last={i === items.length - 1}
              onDragOver={(e) => e.preventDefault()}
              onDragStart={() => setDragId(s.id)}
              onDrop={() => dropOn(s.id)}
              onEdit={() =>
                setDraft({
                  ...s,
                  external: s.href.startsWith("https://"),
                })
              }
              onMove={(dir) => move(i, dir)}
              s={s}
            />
          ) : (
            <ShortcutTile key={s.id} s={s} />
          )
        )}
        {editing ? (
          <button
            className="flex min-w-0 flex-col items-center gap-2 rounded-2xl border border-dashed p-2 text-muted-foreground hover:bg-muted/60"
            onClick={add}
            type="button"
          >
            <span className="flex size-14 items-center justify-center rounded-2xl bg-muted">
              <Icon className="size-6" name="IconPlusLarge" />
            </span>
            <span className="text-xs">Adicionar</span>
          </button>
        ) : null}
      </div>
      {draft ? (
        <ShortcutEditor
          draft={draft}
          onClose={() => setDraft(null)}
          venue={venue}
        />
      ) : null}
    </section>
  );
}

/* --------------------------------- editor -------------------------------- */

function ShortcutEditor({
  draft,
  venue,
  onClose,
}: {
  draft: Draft;
  venue: string;
  onClose: () => void;
}) {
  const [d, setD] = useState<Draft>(draft);
  const [mode, setMode] = useState<"icon" | "image">(
    draft.image ? "image" : "icon"
  );
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const pages = navSections().map((g) => ({
    label: g.label,
    items: g.items,
  }));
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
      // Fill the name and icon from the page the first time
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
    if (!d.id) {
      return;
    }
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      const id = d.id;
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
    ...d,
    icon: mode === "icon" ? d.icon : undefined,
    image: mode === "image" ? d.image : undefined,
  };

  return (
    <Sheet onOpenChange={(open) => (open ? null : onClose())} open>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{d.id ? "Editar atalho" : "Novo atalho"}</SheetTitle>
          <SheetDescription>
            Um botão no Dashboard que abre um módulo do app.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 p-4 pt-0">
          <div className="flex items-center gap-4 rounded-2xl border bg-muted/30 p-4">
            <TileFace s={preview} size="lg" />
            <div className="min-w-0">
              <p className="truncate font-medium">
                {d.label || "Nome do atalho"}
              </p>
              <p className="truncate text-muted-foreground text-xs">
                {d.href ? d.href.replace(BASE, "") : "Escolha a página"}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sc-page">Abre</Label>
            <SelectField
              id="sc-page"
              onValueChange={pickPage}
              value={d.external ? EXTERNAL : d.href}
            >
              <option value="">Escolha um módulo…</option>
              {pages.map((g) => (
                <optgroup key={g.label} label={g.label}>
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
                onChange={(e) => setD((p) => ({ ...p, href: e.target.value }))}
                placeholder="https://"
                value={d.href}
              />
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sc-label">Nome</Label>
            <Input
              id="sc-label"
              maxLength={40}
              onChange={(e) => setD((p) => ({ ...p, label: e.target.value }))}
              placeholder="Ex.: Caixa, Estoque, Escala"
              value={d.label}
            />
          </div>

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

          {error ? <p className="text-destructive text-sm">{error}</p> : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={busy || !d.href || !d.label.trim()}
              onClick={save}
            >
              {busy ? "Salvando…" : "Salvar"}
            </Button>
            <Button onClick={onClose} variant="outline">
              Cancelar
            </Button>
            {d.id ? (
              <Button
                className="ml-auto"
                disabled={busy}
                onClick={remove}
                variant={confirmDelete ? "destructive" : "ghost"}
              >
                <Icon className="size-4" name="IconTrashCan" />
                {confirmDelete ? "Confirmar remoção" : "Remover"}
              </Button>
            ) : null}
          </div>
        </div>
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
  setD: React.Dispatch<React.SetStateAction<Draft>>;
  mode: "icon" | "image";
  setMode: (m: "icon" | "image") => void;
  query: string;
  setQuery: (q: string) => void;
  icons: IconName[];
  file: React.RefObject<HTMLInputElement | null>;
  upload: (f: File | undefined) => void;
}) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label>Aparência</Label>
          <div className="flex rounded-lg border p-0.5 text-xs">
            {(["icon", "image"] as const).map((m) => (
              <button
                className={cn(
                  "rounded-md px-2.5 py-1",
                  mode === m
                    ? "bg-foreground text-background"
                    : "text-muted-foreground"
                )}
                key={m}
                onClick={() => setMode(m)}
                type="button"
              >
                {m === "icon" ? "Ícone" : "Imagem / logo"}
              </button>
            ))}
          </div>
        </div>

        {mode === "icon" ? (
          <>
            <div className="flex items-center gap-2 rounded-lg border px-2">
              <Icon
                className="size-4 text-muted-foreground"
                name="IconSearchMenu"
              />
              <input
                aria-label="Buscar ícone"
                className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar ícone (ex.: beer, chart, people)…"
                value={query}
              />
            </div>
            <div className="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto rounded-lg border p-1.5">
              {icons.map((n) => (
                <button
                  aria-label={n.slice(4)}
                  className={cn(
                    "flex aspect-square items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
                    d.icon === n && "bg-foreground text-background"
                  )}
                  key={n}
                  onClick={() => setD((p) => ({ ...p, icon: n }))}
                  title={n.slice(4)}
                  type="button"
                >
                  <Icon className="size-5" name={n} />
                </button>
              ))}
              {icons.length === 0 ? (
                <p className="col-span-8 py-4 text-center text-muted-foreground text-xs">
                  Nenhum ícone com esse nome.
                </p>
              ) : null}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <input
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="hidden"
              onChange={(e) => upload(e.target.files?.[0])}
              ref={file}
              type="file"
            />
            <Button
              onClick={() => file.current?.click()}
              size="sm"
              variant="outline"
            >
              <Icon className="size-4" name="IconCloudUpload" />
              {d.image ? "Trocar imagem" : "Enviar imagem"}
            </Button>
            {d.image ? (
              <Button
                onClick={() => setD((p) => ({ ...p, image: undefined }))}
                size="sm"
                variant="ghost"
              >
                Remover imagem
              </Button>
            ) : null}
            <p className="w-full text-muted-foreground text-xs">
              PNG, JPG, WEBP ou SVG. A imagem é reduzida para um quadrado
              pequeno, sem cortar.
            </p>
          </div>
        )}
      </div>

      {mode === "icon" ? (
        <div className="flex flex-col gap-2">
          <Label>Cor</Label>
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((c) => (
              <button
                aria-label={`Cor ${c}`}
                className={cn(
                  "size-7 rounded-full ring-offset-2 ring-offset-background",
                  d.color === c && "ring-2 ring-foreground"
                )}
                key={c}
                onClick={() => setD((p) => ({ ...p, color: c }))}
                style={{ background: c }}
                type="button"
              />
            ))}
            <input
              aria-label="Outra cor"
              className="size-7 cursor-pointer rounded-full border bg-transparent"
              onChange={(e) => setD((p) => ({ ...p, color: e.target.value }))}
              type="color"
              value={d.color ?? COLORS[0]}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
