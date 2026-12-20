"use client";

import Link from "next/link";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AiMascot } from "@/components/dashboard/ai-mascot";
import { Icon } from "@/lib/icons";
import { childrenOf, saveNote } from "@/lib/notes/db";
import { tagsOf } from "@/lib/notes/links";
import type { Note } from "@/lib/notes/types";
import { cn } from "@/lib/utils";
import { CoverPreview, NoteIcon } from "./note-hero";

/**
 * Notion-style sidebar: search, home / graph / import tabs, compact page
 * rows with icons, collapsible sections, a getting-started card and a
 * footer with the workspace. Phones also get the recent cards with covers.
 */

const FENCED = /```[\s\S]*?```/g;
const MEDIA = /!\[[^\]]*\]\([^)]*\)/g;
const LINK = /\[([^\]]+)\]\([^)]*\)/g;
const WIKI = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
const MARKS = /^\s*(#{1,6}|[-*+]\s+\[[ xX]\]|[-*+]|\d+[.)]|>)\s*/gm;
const EMPHASIS = /(\*\*|__|~~|==|`)/g;
const TAGS = /(^|\s)#[\p{L}\d_/-]+/gu;
const SPACES = /\s+/g;

/** First words of a note as plain text (no markdown). */
export function preview(content: string, max = 90) {
  const text = content
    .replace(FENCED, " ")
    .replace(MEDIA, " ")
    .replace(LINK, "$1")
    .replace(WIKI, (_m, title: string, label?: string) => label ?? title)
    .replace(MARKS, "")
    .replace(EMPHASIS, "")
    .replace(TAGS, " ")
    .replace(SPACES, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const TreeContext = createContext<{
  all: Note[];
  activeId: string | null;
  onOpen: (id: string) => void;
}>({ all: [], activeId: null, onOpen: () => undefined });

const LIMIT = 8;

function Section({
  title,
  count,
  defaultOpen = true,
  action,
  onDropNote,
  dropHint,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  action?: ReactNode;
  /** Dropping a dragged page on the section (header or empty space). */
  onDropNote?: (id: string) => void;
  dropHint?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const drop = useSectionDrop((id) => onDropNote?.(id));
  return (
    <section
      className={cn("mt-4 rounded-lg transition-colors", drop.over && "bg-foreground/[0.04] ring-1 ring-foreground/20")}
      {...(onDropNote ? drop.props : {})}
    >
      <div className="group/section flex h-7 items-center gap-1 px-2">
        <button
          className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium text-[12px] text-muted-foreground hover:text-foreground"
          onClick={() => setOpen(!open)}
          type="button"
        >
          <span className="truncate">{title}</span>
          {count === undefined ? null : <span className="opacity-60">{count}</span>}
          {drop.over && dropHint ? <span className="truncate font-normal text-foreground/70">· {dropHint}</span> : null}
          <Icon
            className={cn(
              "size-3.5 opacity-0 transition-all group-hover/section:opacity-100",
              !open && "-rotate-90"
            )}
            name="IconChevronDownSmall"
          />
        </button>
        {action ? <span className="opacity-0 transition-opacity group-hover/section:opacity-100">{action}</span> : null}
      </div>
      {open ? <div className="mt-0.5 flex flex-col gap-px">{children}</div> : null}
    </section>
  );
}

function RecentCard({ note, onOpen }: { note: Note; onOpen: () => void }) {
  return (
    <button
      className="flex h-36 w-32 shrink-0 snap-start flex-col overflow-hidden rounded-xl border bg-card text-left shadow-xs transition-transform active:scale-[0.98]"
      onClick={onOpen}
      type="button"
    >
      <CoverPreview className="h-14 w-full shrink-0" cover={note.cover} logoClassName="h-7 max-w-[60%]" />
      <div className="-mt-4 px-2.5">
        <NoteIcon className="text-[26px] drop-shadow-sm" icon={note.icon} />
      </div>
      <p className="line-clamp-2 px-2.5 pt-1 font-medium text-[13px] leading-snug">{note.title || "Sem título"}</p>
    </button>
  );
}

/* ------------------------------ drag and drop ----------------------------- */

const DRAG_TYPE = "application/x-cb-note";

/** True when `id` is `ancestorId` itself or lives somewhere inside it. */
function isInside(all: Note[], ancestorId: string, id: string) {
  const seen = new Set<string>();
  let cur: Note | undefined = all.find((n) => n.id === id);
  while (cur && !seen.has(cur.id)) {
    if (cur.id === ancestorId) {
      return true;
    }
    seen.add(cur.id);
    const parent: string | null | undefined = cur.parentId;
    cur = parent ? all.find((n) => n.id === parent) : undefined;
  }
  return false;
}

/** Moves a page inside another one (it becomes a sub-page). */
function moveInto(all: Note[], dragId: string, targetId: string) {
  const note = all.find((n) => n.id === dragId);
  if (!note || note.parentId === targetId || isInside(all, dragId, targetId)) {
    return false;
  }
  saveNote({ ...note, parentId: targetId, folder: "" });
  return true;
}

/** Moves a page back to the top level of a folder ("" = Privado). */
function moveToFolder(all: Note[], dragId: string, folder: string) {
  const note = all.find((n) => n.id === dragId);
  if (!note || (!note.parentId && note.folder === folder)) {
    return;
  }
  saveNote({ ...note, parentId: null, folder });
}

function setPinned(all: Note[], id: string, pinned: boolean) {
  const note = all.find((n) => n.id === id);
  if (note && note.pinned !== pinned) {
    saveNote({ ...note, pinned });
  }
}

const dragged = (e: React.DragEvent) =>
  e.dataTransfer.types.includes(DRAG_TYPE) ? e.dataTransfer.getData(DRAG_TYPE) || "?" : null;

/** Drop target for a whole section (move to that folder, or pin). */
function useSectionDrop(onDropId: (id: string) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => {
        if (dragged(e)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setOver(true);
        }
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (id) {
          e.preventDefault();
          onDropId(id);
        }
      },
    },
  };
}

/**
 * One compact row: chevron (hover, if it has subpages), icon, title, pin.
 * Drag a row onto another to move it inside (sub-page).
 */
function PageRow({ note, depth = 0 }: { note: Note; depth?: number }) {
  const { all, activeId, onOpen } = useContext(TreeContext);
  const children = childrenOf(all, note.id);
  const [open, setOpen] = useState(false);
  const [over, setOver] = useState(false);
  const [dragging, setDragging] = useState(false);
  const containsActive = children.some(
    (c) => c.id === activeId || all.some((x) => x.id === activeId && x.parentId === c.id)
  );
  const expanded = open || containsActive;
  const active = note.id === activeId;
  return (
    <div>
      <div
        className={cn(
          "group/row flex h-[30px] items-center gap-0.5 rounded-md pr-1 transition-colors",
          active ? "bg-foreground/[0.08] font-medium text-foreground" : "text-foreground/85 hover:bg-foreground/[0.05]",
          over && "bg-foreground/[0.1] ring-2 ring-foreground/30 ring-inset",
          dragging && "opacity-40"
        )}
        draggable
        onDragEnd={() => setDragging(false)}
        onDragLeave={() => setOver(false)}
        onDragOver={(e) => {
          const id = dragged(e);
          if (id && !(id !== "?" && isInside(all, id, note.id))) {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = "move";
            setOver(true);
          }
        }}
        onDragStart={(e) => {
          e.stopPropagation();
          e.dataTransfer.setData(DRAG_TYPE, note.id);
          e.dataTransfer.setData("text/plain", note.title);
          e.dataTransfer.effectAllowed = "move";
          setDragging(true);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          const id = e.dataTransfer.getData(DRAG_TYPE);
          if (id && moveInto(all, id, note.id)) {
            setOpen(true);
          }
        }}
        style={{ paddingLeft: 4 + depth * 14 }}
        title={preview(note.content, 140) || note.title}
      >
        <span className="relative flex size-6 shrink-0 items-center justify-center">
          <span className={cn("flex items-center justify-center", children.length > 0 && "group-hover/row:invisible")}>
            <NoteIcon className="text-[17px] text-muted-foreground" icon={note.icon} />
          </span>
          {children.length > 0 ? (
            <button
              aria-label={expanded ? "Recolher subpáginas" : "Mostrar subpáginas"}
              className="invisible absolute inset-0 flex items-center justify-center rounded text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground group-hover/row:visible"
              onClick={() => setOpen(!expanded)}
              type="button"
            >
              <Icon className={cn("size-3.5 transition-transform", expanded && "rotate-90")} name="IconChevronRight" />
            </button>
          ) : null}
        </span>
        <button
          className="flex h-full min-w-0 flex-1 items-center pl-1.5 text-left"
          onClick={() => onOpen(note.id)}
          type="button"
        >
          <span className="truncate text-[14px]">{note.title || "Sem título"}</span>
        </button>
        <button
          aria-label={note.pinned ? "Desafixar dos favoritos" : "Fixar nos favoritos"}
          aria-pressed={note.pinned}
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded transition-opacity hover:bg-foreground/[0.08]",
            note.pinned
              ? "text-foreground/70 hover:text-foreground"
              : "text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100"
          )}
          onClick={(e) => {
            e.stopPropagation();
            setPinned(all, note.id, !note.pinned);
          }}
          title={note.pinned ? "Desafixar" : "Fixar nos favoritos"}
          type="button"
        >
          <Icon className={cn("size-3.5", !note.pinned && "-rotate-45")} name="IconPin" />
        </button>
      </div>
      {expanded && children.length > 0
        ? children.map((c) => <PageRow depth={depth + 1} key={c.id} note={c} />)
        : null}
    </div>
  );
}
/** Rows with "Ver todas" after the first ones. */
function Rows({ list }: { list: Note[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, LIMIT);
  return (
    <>
      {shown.map((n) => (
        <PageRow key={n.id} note={n} />
      ))}
      {list.length > LIMIT ? (
        <button
          className="flex h-[30px] items-center gap-2 rounded-md pl-1 text-[14px] text-muted-foreground hover:bg-foreground/[0.05]"
          onClick={() => setAll(!all)}
          type="button"
        >
          <span className="flex size-6 items-center justify-center">
            <Icon className="size-4" name={all ? "IconChevronDownSmall" : "IconDotGrid1x3Horizontal"} />
          </span>
          {all ? "Mostrar menos" : `Ver todas (${list.length})`}
        </button>
      ) : null}
    </>
  );
}

function NavRow({
  icon,
  label,
  onClick,
  href,
  hint,
}: {
  icon: ReactNode;
  label: string;
  onClick?: () => void;
  href?: string;
  hint?: string;
}) {
  const cls =
    "flex h-[30px] w-full items-center gap-2 rounded-md pr-2 pl-1 text-left text-[14px] text-foreground/85 transition-colors hover:bg-foreground/[0.05]";
  const inner = (
    <>
      <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
    </>
  );
  return href ? (
    <Link className={cls} href={href}>
      {inner}
    </Link>
  ) : (
    <button className={cls} onClick={onClick} type="button">
      {inner}
    </button>
  );
}

function Tabs({ onGraph, onImport }: { onGraph: () => void; onImport: () => void }) {
  const tab =
    "flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground";
  return (
    <div className="mt-2 flex items-center gap-1">
      <span className="flex h-9 items-center gap-2 rounded-lg bg-foreground/[0.07] px-3 font-medium text-[14px]">
        <Icon className="size-[18px]" name="IconHome" />
        Início
      </span>
      <button aria-label="Grafo de conexões" className={tab} onClick={onGraph} title="Grafo de conexões" type="button">
        <Icon className="size-[18px]" name="IconShapesPlusXSquareCircle" />
      </button>
      <button aria-label="Importar e exportar" className={tab} onClick={onImport} title="Importar e exportar (Notion, Markdown)" type="button">
        <Icon className="size-[18px]" name="IconImport" />
      </button>
      <Link aria-label="Perguntar à IA" className={tab} href="/ia/" title="Perguntar à IA">
        <Icon className="size-[18px]" name="IconBubbleText" />
      </Link>
    </div>
  );
}

/** Loose pages ("") first, then folders A–Z. */
function folderOrder(a: string, b: string) {
  if (a === "" || b === "") {
    return a === "" ? -1 : 1;
  }
  return a.localeCompare(b);
}

function useSections(notes: Note[]) {
  return useMemo(() => {
    const ids = new Set(notes.map((n) => n.id));
    const roots = notes.filter((n) => !(n.parentId && ids.has(n.parentId)));
    const byTitle = (a: Note, b: Note) => a.title.localeCompare(b.title);
    // Favorites: every pinned page, sub-pages included
    const pinned = notes.filter((n) => n.pinned).sort(byTitle);
    const folders = new Map<string, Note[]>();
    for (const n of roots.filter((r) => !r.pinned)) {
      folders.set(n.folder, [...(folders.get(n.folder) ?? []), n]);
    }
    const grouped = [...folders.entries()]
      .map(([name, list]) => [name, list.sort(byTitle)] as const)
      .sort(([a], [b]) => folderOrder(a, b));
    const recents = [...notes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10);
    return { pinned, grouped, recents };
  }, [notes]);
}

function useTagCounts(notes: Note[]) {
  return useMemo(() => {
    const count = new Map<string, number>();
    for (const n of notes) {
      for (const t of tagsOf(n.content)) {
        count.set(t, (count.get(t) ?? 0) + 1);
      }
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
  }, [notes]);
}

function SearchResults({ notes, q, tag }: { notes: Note[]; q: string; tag: string | null }) {
  const results = notes
    .filter(
      (n) =>
        (!q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)) &&
        (!tag || tagsOf(n.content).includes(tag))
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <Section count={results.length} title="Resultados">
      {results.map((n) => (
        <PageRow key={n.id} note={n} />
      ))}
      {results.length === 0 ? <p className="px-2 py-6 text-center text-muted-foreground text-sm">Nada encontrado.</p> : null}
    </Section>
  );
}

const SETUP_KEY = "cb:notes:setup-hidden";

/** "Comece por aqui": steps checked from the notes themselves. */
function SetupCard({
  notes,
  tags,
  onNew,
  onImport,
  onGraph,
}: {
  notes: Note[];
  tags: number;
  onNew: () => void;
  onImport: () => void;
  onGraph: () => void;
}) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => setHidden(localStorage.getItem(SETUP_KEY) === "1"), []);
  const linked = notes.some((n) => n.content.includes("[["));
  const steps = [
    { done: notes.length > 0, label: "Criar a primeira página", onClick: onNew },
    { done: notes.some((n) => n.pinned), label: "Fixar uma página", onClick: undefined },
    { done: tags > 0, label: "Usar uma #tag", onClick: undefined },
    { done: linked, label: "Ligar notas com [[ ]]", onClick: onGraph },
    { done: notes.some((n) => Boolean(n.cover)), label: "Pôr uma capa numa página", onClick: undefined },
  ];
  const done = steps.filter((s) => s.done).length;
  if (hidden || done === steps.length) {
    return null;
  }
  return (
    <div className="mx-1 mt-4 rounded-xl border p-3">
      <div className="flex items-center justify-between">
        <span className="font-medium text-[13px] text-muted-foreground">Comece por aqui</span>
        <button
          aria-label="Ocultar"
          className="rounded p-0.5 text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
          onClick={() => {
            localStorage.setItem(SETUP_KEY, "1");
            setHidden(true);
          }}
          type="button"
        >
          <Icon className="size-3.5" name="IconCrossSmall" />
        </button>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-foreground/[0.08]">
        <div className="h-full rounded-full bg-foreground/40" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ul className="mt-2.5 flex flex-col gap-1.5">
        {steps.map((s) => (
          <li key={s.label}>
            <button
              className={cn(
                "flex w-full items-center gap-2 text-left text-[13px]",
                s.done ? "text-muted-foreground line-through" : "hover:text-foreground"
              )}
              disabled={s.done || !s.onClick}
              onClick={s.onClick}
              type="button"
            >
              {s.done ? (
                <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted-foreground/60 text-background">
                  <Icon className="size-3" name="IconCheckmark2Small" />
                </span>
              ) : (
                <span className="size-4 shrink-0 rounded-full border-[1.5px] border-muted-foreground/60" />
              )}
              {s.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function NotesExplorer({
  notes,
  activeId,
  tag,
  onTag,
  onOpen,
  onNew,
  onGraph,
  onImport,
}: {
  notes: Note[];
  activeId: string | null;
  tag: string | null;
  onTag: (tag: string | null) => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  onGraph: () => void;
  onImport: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const q = query.trim().toLowerCase();
  const { pinned, grouped, recents } = useSections(notes);
  const tags = useTagCounts(notes);
  const filtering = Boolean(q || tag);

  // "/" focuses the search (Ctrl+K is the app's global search)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !el.closest("input, textarea, [contenteditable], .cm-editor")) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <TreeContext.Provider value={{ all: notes, activeId, onOpen }}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pt-1">
          <label className="flex h-9 items-center gap-2 rounded-lg border bg-background/60 px-2.5 focus-within:ring-2 focus-within:ring-ring">
            <Icon className="size-4 shrink-0 text-muted-foreground" name="IconMagnifyingGlass" />
            <input
              aria-label="Buscar nas notas"
              className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Buscar ou perguntar"
              ref={search}
              value={query}
            />
            {query ? (
              <button aria-label="Limpar busca" onClick={() => setQuery("")} type="button">
                <Icon className="size-4 text-muted-foreground" name="IconCrossSmall" />
              </button>
            ) : (
              <kbd className="rounded border bg-foreground/[0.05] px-1.5 font-sans text-[11px] text-muted-foreground">/</kbd>
            )}
          </label>
          <Tabs onGraph={onGraph} onImport={onImport} />
          {tag ? (
            <button
              className="mt-3 ml-1 flex w-fit items-center gap-1 rounded-full bg-foreground/10 px-2.5 py-0.5 text-foreground text-xs"
              onClick={() => onTag(null)}
              type="button"
            >
              #{tag}
              <Icon className="size-3" name="IconCrossSmall" />
            </button>
          ) : null}

          {filtering ? (
            <SearchResults notes={notes} q={q} tag={tag} />
          ) : (
            <>
              {recents.length > 0 ? (
                <>
                  {/* Phones: cards with covers; desktop: compact rows */}
                  <section className="mt-4 md:hidden">
                    <p className="px-2 font-medium text-[12px] text-muted-foreground">Recentes</p>
                    <div className="-mx-1.5 mt-1.5 flex snap-x gap-2.5 overflow-x-auto px-1.5 pb-1">
                      {recents.map((n) => (
                        <RecentCard key={n.id} note={n} onOpen={() => onOpen(n.id)} />
                      ))}
                    </div>
                  </section>
                  <div className="hidden md:block">
                    <Section title="Recentes">
                      {recents.slice(0, 4).map((n) => (
                        <PageRow key={n.id} note={n} />
                      ))}
                    </Section>
                  </div>
                </>
              ) : null}
              <Section title="Assistente">
                <NavRow href="/ia/" icon={<AiMascot className="size-5" />} label="Pergunte à IA" />
                <NavRow href="/agentes/" icon={<Icon className="size-[18px]" name="IconAgents" />} label="Novo agente" />
              </Section>
              <Section
                count={pinned.length || undefined}
                dropHint="fixar"
                onDropNote={(id) => setPinned(notes, id, true)}
                title="Favoritos"
              >
                {pinned.length > 0 ? (
                  <Rows list={pinned} />
                ) : (
                  <p className="flex items-center gap-2 rounded-md border border-dashed px-2.5 py-2 text-[12px] text-muted-foreground">
                    <Icon className="size-3.5 shrink-0 -rotate-45" name="IconPin" />
                    Clique no alfinete de uma página ou arraste-a para cá.
                  </p>
                )}
              </Section>
              {grouped.map(([folder, list]) => (
                <Section
                  action={
                    <button
                      aria-label="Nova página"
                      className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
                      onClick={onNew}
                      type="button"
                    >
                      <Icon className="size-3.5" name="IconPlusSmall" />
                    </button>
                  }
                  dropHint="mover para cá"
                  key={folder || "root"}
                  onDropNote={(id) => moveToFolder(notes, id, folder)}
                  title={folder || "Privado"}
                >
                  <Rows list={list} />
                </Section>
              ))}
              {notes.length === 0 ? (
                <Section title="Privado">
                  <NavRow icon={<Icon className="size-[18px]" name="IconPlusSmall" />} label="Nova página" onClick={onNew} />
                </Section>
              ) : null}
              {tags.length > 0 ? (
                <Section count={tags.length} defaultOpen={false} title="Tags">
                  <div className="flex flex-wrap gap-1 px-2 pt-1">
                    {tags.map(([t, n]) => (
                      <button
                        className="rounded-md bg-foreground/[0.05] px-2 py-0.5 text-[12px] text-muted-foreground hover:text-foreground"
                        key={t}
                        onClick={() => onTag(t)}
                        type="button"
                      >
                        #{t} <span className="opacity-60">{n}</span>
                      </button>
                    ))}
                  </div>
                </Section>
              ) : null}
              <div className="mt-6">
                <NavRow icon={<Icon className="size-[18px]" name="IconImport" />} label="Importar do Notion" onClick={onImport} />
                <NavRow icon={<Icon className="size-[18px]" name="IconShapesPlusXSquareCircle" />} label="Grafo de conexões" onClick={onGraph} />
              </div>
              <SetupCard notes={notes} onGraph={onGraph} onImport={onImport} onNew={onNew} tags={tags.length} />
            </>
          )}
          <div className="h-4" />
        </div>
        <div className="flex items-center gap-2 border-t px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-foreground text-background">
            <Icon className="size-4" name="IconNotebook" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-[13px]">Notas</span>
            <span className="block text-[11px] text-muted-foreground">
              {notes.length} {notes.length === 1 ? "página" : "páginas"}
            </span>
          </span>
          <Link
            aria-label="Perguntar à IA"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground md:hidden"
            href="/ia/"
          >
            <Icon className="size-[18px]" name="IconBubbleText" />
          </Link>
          <button
            aria-label="Nova página"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
            onClick={onNew}
            title="Nova página"
            type="button"
          >
            <Icon className="size-[18px]" name="IconEditBig" />
          </button>
        </div>
      </div>
    </TreeContext.Provider>
  );
}