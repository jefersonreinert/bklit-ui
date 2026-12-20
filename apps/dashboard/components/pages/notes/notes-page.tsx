"use client";

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { useLiveWriter } from "@/lib/ai/live-writer";
import { useNoteAgent } from "@/lib/ai/note-agent";
import { appLocale } from "@/lib/i18n/locale";
import { Icon } from "@/lib/icons";
import {
  LAYOUT_DEFAULTS,
  setLayoutPref,
  useLayoutPrefs,
} from "@/lib/layout-prefs";
import {
  createNote,
  currentNotes,
  deleteNote,
  saveNote,
  useNotes,
} from "@/lib/notes/db";
import {
  backlinks,
  buildGraph,
  findByTitle,
  type GraphNode,
  neighbors,
} from "@/lib/notes/links";
import { downloadBlob, exportNotion } from "@/lib/notes/notion/export";
import type { Note } from "@/lib/notes/types";
import { connectedKeys, useConnectors } from "@/lib/use-connectors";
import { cn } from "@/lib/utils";
import { type AiNotice, NoteAiBar } from "./note-ai";
import { BlockStudio, newCustomBlockText } from "./note-custom";
import { NoteEditor } from "./note-editor";
import { NoteHero, NoteIcon } from "./note-hero";
import { type MarkdownActions, NoteMarkdown } from "./note-markdown";
import { NoteRadial } from "./note-radial";
import { NotesExplorer } from "./notes-explorer";
import { NotesGraph } from "./notes-graph";
import { TransferSheet } from "./notes-transfer";
import { ResizeHandle } from "./resize-handle";

type Mode = "read" | "edit" | "split";
const MODE_KEY = "cb:notes:mode";
const ACTIVE_KEY = "cb:notes:active";
const TASK_MARK = /\[( |x|X)\]/;

/** Where a note opens: side peek, centered window or the whole page. */
type OpenAs = "side" | "center" | "full";
const OPEN_AS_KEY = "cb:notes:open-as";
const PEEK_KEY = "cb:notes:peek";
const OPEN_AS: {
  id: OpenAs;
  label: string;
  hint: string;
  icon: "IconLayoutAlignRight" | "IconWindow" | "IconExpand";
}[] = [
  {
    id: "side",
    label: "Abrir ao lado",
    hint: "Painel à direita, a lista continua visível",
    icon: "IconLayoutAlignRight",
  },
  {
    id: "center",
    label: "Abrir no centro",
    hint: "Janela no meio da tela",
    icon: "IconWindow",
  },
  {
    id: "full",
    label: "Página inteira",
    hint: "Ocupa toda a área das notas",
    icon: "IconExpand",
  },
];
const isOpenAs = (v: string | null): v is OpenAs =>
  v === "side" || v === "center" || v === "full";
/**
 * Per-note window memory: how each page was last opened (side / center /
 * full), where its window was dragged to and how big it was.
 */
const WIN_KEY = "cb:notes:windows";
interface WinPrefs {
  as?: OpenAs;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  side?: number;
}
function readWins(): Record<string, WinPrefs> {
  try {
    const v = JSON.parse(localStorage.getItem(WIN_KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
const winOf = (id: string): WinPrefs => readWins()[id] ?? {};
function saveWin(id: string, patch: WinPrefs) {
  const all = readWins();
  all[id] = { ...all[id], ...patch };
  writePref(WIN_KEY, JSON.stringify(all));
}
/** Peeks only make sense with room for them (desktop). */
const wideScreen = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(min-width: 1024px)").matches;

function readPref(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode
  }
}

function download(note: Note) {
  const blob = new Blob([`# ${note.title}\n\n${note.content}`], {
    type: "text/markdown",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${note.title || "nota"}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Renames a note and rewrites [[Old]] links in the other notes. */
function rename(notes: Note[], note: Note, title: string) {
  const next = title.trim() || "Sem título";
  if (next === note.title) {
    return;
  }
  const escaped = note.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`\\[\\[${escaped}(\\]\\]|\\||#)`, "gi");
  for (const other of notes) {
    const content = other.content.replace(pattern, `[[${next}$1`);
    if (other.id !== note.id && content !== other.content) {
      saveNote({ ...other, content });
    }
  }
  saveNote({ ...note, title: next });
}

function ModeSwitch({
  mode,
  onMode,
}: {
  mode: Mode;
  onMode: (m: Mode) => void;
}) {
  const modes: [Mode, string][] = [
    ["read", "Ler"],
    ["edit", "Editar"],
    ["split", "Dividir"],
  ];
  return (
    <div className="flex rounded-full bg-muted p-0.5 text-sm">
      {modes.map(([m, label]) => (
        <button
          className={cn(
            "rounded-full px-3 py-1 transition-colors",
            mode === m ? "bg-card shadow-sm" : "text-muted-foreground",
            m === "split" && "hidden lg:block"
          )}
          key={m}
          onClick={() => onMode(m)}
          type="button"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Desktop layout: notes list, full width, connections panel. */
function LayoutButtons() {
  const prefs = useLayoutPrefs();
  const btn = (on: boolean) =>
    cn(
      "hidden size-8 items-center justify-center rounded-md transition-colors lg:flex",
      on
        ? "bg-muted text-foreground"
        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
    );
  return (
    <div className="flex items-center gap-0.5">
      <button
        aria-label={
          prefs.notesExplorer
            ? "Esconder lista de notas"
            : "Mostrar lista de notas"
        }
        aria-pressed={prefs.notesExplorer}
        className={btn(prefs.notesExplorer)}
        onClick={() => setLayoutPref("notesExplorer", !prefs.notesExplorer)}
        title="Lista de notas"
        type="button"
      >
        <Icon className="size-4" name="IconLayoutAlignLeft" />
      </button>
      <button
        aria-label={prefs.notesWide ? "Largura normal" : "Largura total"}
        aria-pressed={prefs.notesWide}
        className={btn(prefs.notesWide)}
        onClick={() => setLayoutPref("notesWide", !prefs.notesWide)}
        title={prefs.notesWide ? "Largura normal" : "Largura total"}
        type="button"
      >
        <Icon className="size-4" name="IconArrowsAllSides" />
      </button>
      <button
        aria-label={prefs.notesPanel ? "Esconder conexões" : "Mostrar conexões"}
        aria-pressed={prefs.notesPanel}
        className={cn(btn(prefs.notesPanel), "lg:hidden xl:flex")}
        onClick={() => setLayoutPref("notesPanel", !prefs.notesPanel)}
        title="Conexões"
        type="button"
      >
        <Icon className="size-4" name="IconLayoutAlignRight" />
      </button>
    </div>
  );
}

/** "Abrir em": side / center / full page — remembered for the next notes. */
function OpenAsMenu({
  value,
  onChange,
}: {
  value: OpenAs;
  onChange: (v: OpenAs) => void;
}) {
  const current = OPEN_AS.find((o) => o.id === value) ?? {
    id: "full",
    label: "Página inteira",
    hint: "",
    icon: "IconExpand",
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label={`Abrir notas: ${current.label}`}
            className="hidden lg:inline-flex"
            size="icon-sm"
            title={`Abrir notas: ${current.label}`}
            variant="ghost"
          />
        }
      >
        <Icon className="size-4" name={current.icon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <p className="px-2 pt-1.5 pb-1 font-medium text-muted-foreground text-xs">
          Abrir as páginas em
        </p>
        {OPEN_AS.map((o) => (
          <DropdownMenuItem
            className="items-start gap-2.5 py-2"
            key={o.id}
            onClick={() => onChange(o.id)}
          >
            <Icon className="mt-0.5 size-4 shrink-0" name={o.icon} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm">{o.label}</span>
              <span className="text-muted-foreground text-xs">{o.hint}</span>
            </span>
            {o.id === value ? (
              <Icon className="mt-0.5 size-4 shrink-0" name="IconCheckmark2Small" />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NoteHeader({
  note,
  notes,
  mode,
  onMode,
  onBack,
  onDeleted,
  onOpenNote,
  onTransfer,
  openAs,
  onOpenAs,
  peek,
}: {
  onTransfer: () => void;
  note: Note;
  notes: Note[];
  mode: Mode;
  onMode: (m: Mode) => void;
  onBack: () => void;
  onDeleted: () => void;
  onOpenNote: (n: Note) => void;
  openAs: OpenAs;
  onOpenAs: (v: OpenAs) => void;
  peek?: { onClose: () => void; onExpand: () => void };
}) {
  const parent = notes.find((n) => n.id === note.parentId);
  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-2 border-b",
        peek
          ? "h-12 bg-muted/40 pr-2 pl-2.5 backdrop-blur"
          : "h-12 px-3 md:px-4"
      )}
      data-drag-handle={peek ? "" : undefined}
    >
      {peek ? (
        <span
          className="hidden size-8 shrink-0 items-center justify-center rounded-lg border bg-background text-lg shadow-xs lg:flex"
          title={note.title}
        >
          <NoteIcon icon={note.icon} />
        </span>
      ) : null}
      <Button
        aria-label="Voltar"
        className="lg:hidden"
        onClick={onBack}
        size="icon-sm"
        variant="ghost"
      >
        <Icon className="size-4" name="IconChevronLeft" />
      </Button>
      {peek ? (
        <div className="hidden min-w-0 flex-1 flex-col justify-center leading-tight lg:flex">
          <span className="truncate font-medium text-foreground text-sm">
            {note.title || "Sem título"}
          </span>
          {parent ? (
            <button
              className="flex w-fit max-w-full items-center gap-1 truncate text-muted-foreground text-xs hover:text-foreground"
              onClick={() => onOpenNote(parent)}
              type="button"
            >
              <NoteIcon icon={parent.icon} />
              <span className="truncate">{parent.title}</span>
            </button>
          ) : (
            <span className="text-muted-foreground text-xs">Notas</span>
          )}
        </div>
      ) : null}
      <p
        className={cn(
          "flex min-w-0 flex-1 items-center gap-1.5 truncate text-muted-foreground text-sm",
          peek && "lg:hidden"
        )}
      >
        {parent ? (
          <>
            <NoteIcon icon={parent.icon} />
            <span className="truncate">{parent.title}</span>
            <span>/</span>
          </>
        ) : null}
        <NoteIcon icon={note.icon} />
        <span className="truncate text-foreground">{note.title}</span>
      </p>
      <OpenAsMenu onChange={onOpenAs} value={openAs} />
      {peek ? null : <LayoutButtons />}
      <ModeSwitch mode={mode} onMode={onMode} />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button aria-label="Mais opções" size="icon-sm" variant="ghost" />
          }
        >
          <Icon className="size-4" name="IconDotGrid1x3Horizontal" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onClick={() => saveNote({ ...note, pinned: !note.pinned })}
          >
            {note.pinned ? "Desafixar" : "Fixar no topo"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() =>
              onOpenNote(
                createNote({ title: "Nova página", parentId: note.id })
              )
            }
          >
            Nova subpágina
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onTransfer}>
            Importar do Notion…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => download(note)}>
            Exportar .md
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={async () => {
              const { blob } = await exportNotion(notes, [note.id]);
              downloadBlob(blob, `${note.title || "pagina"}.zip`);
            }}
          >
            Exportar para o Notion (.zip)
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              deleteNote(note.id);
              onDeleted();
            }}
            variant="destructive"
          >
            Excluir nota
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {peek ? (
        <div className="ml-1 hidden items-center gap-0.5 border-l pl-1.5 lg:flex">
          <Button
            aria-label="Abrir como página inteira"
            onClick={peek.onExpand}
            size="icon-sm"
            title="Abrir como página inteira"
            variant="ghost"
          >
            <Icon className="size-4" name="IconArrowsAllSides" />
          </Button>
          <Button
            aria-label="Fechar"
            className="hover:bg-destructive/10 hover:text-destructive"
            onClick={peek.onClose}
            size="icon-sm"
            title="Fechar (Esc)"
            variant="ghost"
          >
            <Icon className="size-4" name="IconCrossMedium" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function SidePanel({
  note,
  notes,
  onOpen,
  width,
}: {
  note: Note;
  notes: Note[];
  onOpen: (n: Note) => void;
  width: number;
}) {
  const linked = neighbors(notes, note);
  const back = backlinks(notes, note);
  return (
    <div className="relative hidden min-h-0 xl:flex">
      <ResizeHandle
        defaultWidth={LAYOUT_DEFAULTS.notesPanelWidth}
        label="Largura do painel de conexões"
        max={720}
        min={240}
        onWidth={(w, done) => setLayoutPref("notesPanelWidth", w, done)}
        side="left"
        width={width}
      />
      <aside className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto border-l p-5">
        <div>
          <p className="mb-1 font-medium text-sm">Conexões</p>
          <p className="mb-2 text-muted-foreground text-xs">
            {linked.length} notas ligadas
          </p>
          <NoteRadial
            key={note.id}
            linked={linked}
            note={note}
            onOpen={onOpen}
          />
        </div>
        <div>
          <p className="mb-2 font-medium text-sm">Mencionada em</p>
          {back.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              Nenhuma nota aponta para esta ainda.
            </p>
          ) : (
            back.map((b) => (
              <button
                className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-foreground text-sm underline decoration-foreground/30 underline-offset-4 hover:bg-muted"
                key={b.id}
                onClick={() => onOpen(b)}
                type="button"
              >
                {b.title}
              </button>
            ))
          )}
        </div>
        <p className="mt-auto text-muted-foreground text-xs">
          Editada {new Date(note.updatedAt).toLocaleString(appLocale())}
        </p>
      </aside>
    </div>
  );
}

function GraphView({
  notes,
  activeId,
  onNode,
  onClose,
}: {
  notes: Note[];
  activeId: string | null;
  onNode: (n: GraphNode) => void;
  onClose: () => void;
}) {
  const [tags, setTags] = useState(true);
  const graph = useMemo(() => buildGraph(notes, { tags }), [notes, tags]);
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden bg-[radial-gradient(ellipse_at_center,color-mix(in_oklab,var(--foreground)_6%,transparent),transparent_70%)]">
      <NotesGraph
        activeId={activeId}
        edges={graph.edges}
        nodes={graph.nodes}
        onOpen={onNode}
      />
      <div className="absolute top-3 left-3 flex items-center gap-2 rounded-full border bg-background/80 px-3 py-1.5 text-xs backdrop-blur">
        <span className="size-2.5 rounded-full bg-[var(--chart-2)]" /> Notas
        <button
          className="flex items-center gap-1.5"
          onClick={() => setTags(!tags)}
          type="button"
        >
          <span
            className={cn(
              "size-2.5 rounded-full bg-[var(--chart-4)]",
              !tags && "opacity-30"
            )}
          />
          <span className={cn(!tags && "line-through opacity-60")}>Tags</span>
        </button>
        <span className="size-2.5 rounded-full border border-[var(--chart-5)]" />{" "}
        A criar
      </div>
      <Button
        className="absolute top-3 right-3"
        onClick={onClose}
        size="sm"
        variant="outline"
      >
        Fechar grafo
      </Button>
      <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 text-muted-foreground text-xs">
        Arraste para mover · role ou pinça para zoom · toque num ponto para
        abrir
      </p>
    </div>
  );
}

function useNotesState() {
  const { ready, notes } = useNotes();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("read");
  const [view, setView] = useState<"note" | "graph">("note");
  const [tag, setTag] = useState<string | null>(null);
  const [transfer, setTransfer] = useState(false);
  const [openAs, setOpenAs] = useState<OpenAs>("side");
  const [peekId, setPeekId] = useState<string | null>(null);
  const [peekAs, setPeekAs] = useState<Exclude<OpenAs, "full">>("side");
  useEffect(() => {
    setActiveId(readPref(ACTIVE_KEY));
    const m = readPref(MODE_KEY);
    if (m === "read" || m === "edit" || m === "split") {
      setMode(m);
    }
    const o = readPref(OPEN_AS_KEY);
    const global = isOpenAs(o) ? o : "side";
    setOpenAs(global);
    const peek = wideScreen() ? readPref(PEEK_KEY) || null : null;
    if (peek) {
      const as = winOf(peek).as ?? global;
      setPeekAs(as === "center" ? "center" : "side");
      setPeekId(peek);
    }
  }, []);

  const setPeek = (id: string | null) => {
    setPeekId(id);
    writePref(PEEK_KEY, id ?? "");
  };
  const setPage = (id: string | null) => {
    setActiveId(id);
    writePref(ACTIVE_KEY, id ?? "");
  };
  /** Opens a note where the user chose: side peek, center window or full page. */
  const open = (id: string | null) => {
    setView("note");
    const as = id ? (winOf(id).as ?? openAs) : "full";
    if (id && as !== "full" && wideScreen() && id !== activeId) {
      setPeekAs(as);
      setPeek(id);
      return;
    }
    setPeek(null);
    setPage(id);
  };
  const closePeek = () => setPeek(null);
  const expandPeek = () => {
    if (peekId) {
      setPage(peekId);
    }
    setPeek(null);
  };
  /** Changing the option also moves the note on screen right away. */
  const changeOpenAs = (next: OpenAs, from: string | null) => {
    setOpenAs(next);
    writePref(OPEN_AS_KEY, next);
    if (!from) {
      return;
    }
    saveWin(from, { as: next });
    if (next === "full") {
      setPeek(null);
      setPage(from);
      return;
    }
    setPeekAs(next);
    if (from === activeId) {
      setPage(null);
      setPeek(from);
    }
  };
  const changeMode = (m: Mode) => {
    setMode(m);
    writePref(MODE_KEY, m);
  };
  const openTitle = (title: string) => {
    const found = findByTitle(notes, title);
    open(found ? found.id : createNote({ title }).id);
  };
  return {
    ready,
    notes,
    activeId,
    open,
    openTitle,
    mode,
    changeMode,
    view,
    setView,
    tag,
    setTag,
    transfer,
    setTransfer,
    openAs,
    changeOpenAs,
    peekId,
    peekAs,
    closePeek,
    expandPeek,
  };
}

type NotesState = ReturnType<typeof useNotesState>;

function toggleTask(content: string, lineIndex: number) {
  const lines = content.split("\n");
  lines[lineIndex] = (lines[lineIndex] ?? "").replace(TASK_MARK, (m) =>
    m === "[ ]" ? "[x]" : "[ ]"
  );
  return lines.join("\n");
}

function NoteArea({
  note,
  s,
  peek = false,
}: {
  note: Note;
  s: NotesState;
  peek?: boolean;
}) {
  const actions: MarkdownActions = {
    exists: (t) => Boolean(findByTitle(s.notes, t)),
    onLink: s.openTitle,
    hasId: (id) => s.notes.some((n) => n.id === id),
    onOpenId: (id) => {
      if (s.notes.some((n) => n.id === id)) {
        s.open(id);
      }
    },
    onTag: (t) => s.setTag(t),
    onToggleTask: (line) =>
      saveNote({ ...note, content: toggleTask(note.content, line) }),
    database: {
      save: (start, end, json) => {
        const base = latest.current;
        const lines = base.content.split("\n");
        const fence = lines[start] ?? "";
        lines.splice(start, end - start + 1, fence.trim(), json, "```");
        saveNote({ ...base, content: lines.join("\n") });
      },
      page: (id) => {
        const n = s.notes.find((x) => x.id === id);
        return n
          ? { title: n.title, icon: n.icon, content: n.content }
          : undefined;
      },
      open: (id) => s.open(id),
      createRow: (title) =>
        createNote({ title, parentId: note.id, folder: note.folder }).id,
      renameRow: (id, title) => {
        const n = s.notes.find((x) => x.id === id);
        if (n && title.trim()) {
          rename(s.notes, n, title.trim());
        }
      },
      deleteRow: (id) => deleteNote(id),
    },
    custom: {
      save: (start, end, text) => {
        const base = latest.current;
        const lines = base.content.split("\n");
        lines.splice(start, end - start + 1, ...(text ? text.split("\n") : []));
        saveNote({ ...base, content: lines.join("\n") });
      },
      open: (id) => s.open(id),
      noteTitle: note.title,
    },
  };
  const latest = useRef(note);
  latest.current = note;
  const [studio, setStudio] = useState(false);
  const { status } = useConnectors();
  const writer = useLiveWriter((content) =>
    saveNote({ ...latest.current, content })
  );
  const agent = useNoteAgent();
  const [notice, setNotice] = useState<AiNotice | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const writeText = (
    instruction: string,
    mode: "append" | "replace",
    content: string
  ) =>
    writer.start({
      title: latest.current.title,
      content,
      instruction,
      mode,
      titles: s.notes.map((n) => n.title),
      connectors: connectedKeys(status),
    });
  /** Any request: page actions (icon, cover, databases…) and/or writing. */
  const ask = async (
    instruction: string,
    mode: "append" | "replace",
    direct?: boolean
  ) => {
    setNotice(null);
    if (direct) {
      writeText(instruction, mode, latest.current.content);
      return;
    }
    const out = await agent.run({
      note: latest.current,
      notes: s.notes,
      instruction,
      mode,
      connectors: connectedKeys(status),
      rename: (n, title) => rename(currentNotes(), n, title),
    });
    if (!out) {
      return;
    }
    if (out.write) {
      writeText(out.write.instruction || instruction, out.write.mode, out.content);
    }
    const did = out.done.join(" · ");
    const text = out.message || (did ? `Feito: ${did}` : "");
    if (text && (out.done.length > 0 || !out.write)) {
      setNotice({
        text,
        warning: out.errors.length ? out.errors.join("; ") : undefined,
        onUndo: out.done.length > 0 ? out.undo : undefined,
      });
    }
  };
  // Thinking about the request, then writing, then any error left over
  let aiState = writer.state;
  if (agent.state.status === "thinking") {
    aiState = agent.state;
  } else if (writer.state.status === "idle" && agent.state.status === "error") {
    aiState = agent.state;
  }
  const liveRef = useRef<HTMLDivElement>(null);
  const writing = writer.live !== null;
  useEffect(() => {
    if (writing) {
      liveRef.current?.scrollIntoView({ block: "end" });
    }
  });
  const layout = useLayoutPrefs();
  const wide = layout.notesWide;
  const showEditor = !writing && (s.mode === "edit" || s.mode === "split");
  const showReader = writing || s.mode === "read" || s.mode === "split";
  const hero = (
    <NoteHero
      note={note}
      notes={s.notes}
      onOpen={(n) => s.open(n.id)}
      onRename={(title) => rename(s.notes, note, title)}
      wide={wide}
    />
  );
  let articleWidth = "max-w-3xl";
  if (wide) {
    articleWidth = "max-w-none";
  } else if (note.content.includes("```database")) {
    articleWidth = "max-w-6xl";
  }
  return (
    <>
      <div
        className={cn(
          "relative flex min-h-0 min-w-0 flex-col",
          peek && "flex-1"
        )}
      >
        <NoteHeader
          mode={s.mode}
          note={note}
          notes={s.notes}
          onBack={peek ? s.closePeek : () => s.open(null)}
          onDeleted={peek ? s.closePeek : () => s.open(null)}
          onMode={s.changeMode}
          onOpenAs={(v) => s.changeOpenAs(v, note.id)}
          onOpenNote={(n) => s.open(n.id)}
          onTransfer={() => s.setTransfer(true)}
          openAs={peek ? s.peekAs : "full"}
          peek={
            peek ? { onClose: s.closePeek, onExpand: s.expandPeek } : undefined
          }
        />
        <div
          className={cn(
            "grid min-h-0 flex-1",
            s.mode === "split" && "lg:grid-cols-2"
          )}
        >
          {showEditor ? (
            <NoteEditor
              header={s.mode === "edit" ? hero : null}
              key={note.id}
              note={note}
              onChange={(content) => saveNote({ ...note, content })}
              titles={s.notes.map((n) => n.title)}
              wide={wide}
            />
          ) : null}
          {showReader ? (
            <div
              className={cn(
                "min-h-0 overflow-y-auto",
                !writing && s.mode === "split" && "hidden border-l lg:block"
              )}
            >
              {hero}
              <article
                className={cn("mx-auto px-5 pb-32 md:px-12", articleWidth)}
              >
                <NoteMarkdown
                  actions={actions}
                  text={writing ? `${writer.live}▍` : note.content}
                />
                <div ref={liveRef} />
                {!writing && note.content.trim() === "" ? (
                  <button
                    className="text-muted-foreground text-sm"
                    onClick={() => s.changeMode("edit")}
                    type="button"
                  >
                    Nota vazia — toque para escrever.
                  </button>
                ) : null}
              </article>
            </div>
          ) : null}
        </div>
        <NoteAiBar
          assets={{
            icon: note.icon,
            cover: note.cover,
            onPick: (kind, value) =>
              saveNote({ ...latest.current, [kind]: value }),
          }}
          notice={notice}
          onCustomBlock={() => setStudio(true)}
          onDismiss={dismissNotice}
          onStart={ask}
          onStop={() => {
            agent.stop();
            writer.stop();
          }}
          state={aiState}
        />
        {studio ? (
          <BlockStudio
            noteTitle={note.title}
            onClose={() => setStudio(false)}
            onSave={(g, prompt) => {
              const base = latest.current;
              const text = base.content.trimEnd();
              saveNote({
                ...base,
                content: `${text}${text ? "\n\n" : ""}${newCustomBlockText(g, prompt)}\n`,
              });
              setStudio(false);
            }}
          />
        ) : null}
      </div>
      {layout.notesPanel && !peek ? (
        <SidePanel
          note={note}
          notes={s.notes}
          onOpen={(n) => s.open(n.id)}
          width={layout.notesPanelWidth}
        />
      ) : null}
    </>
  );
}

const PEEK_W_KEY = "cb:notes:peek-w";
const PEEK_W_DEFAULT = 720;
const WIN_MIN_W = 420;
const WIN_MIN_H = 320;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Edge = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

function defaultRect(): Rect {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(1000, vw - 64);
  const h = Math.round(vh * 0.86);
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}
/** Keeps the window on screen (after a drag or when the app shrinks). */
function clampRect(r: Rect): Rect {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.round(Math.min(Math.max(r.w, WIN_MIN_W), vw - 16));
  const h = Math.round(Math.min(Math.max(r.h, WIN_MIN_H), vh - 16));
  return {
    w,
    h,
    x: Math.round(Math.min(Math.max(r.x, 8), vw - w - 8)),
    y: Math.round(Math.min(Math.max(r.y, 8), vh - h - 8)),
  };
}
function resizeRect(start: Rect, edge: Edge, dx: number, dy: number): Rect {
  if (edge === "move") {
    return { ...start, x: start.x + dx, y: start.y + dy };
  }
  const r = { ...start };
  if (edge.includes("e")) {
    r.w = Math.max(WIN_MIN_W, start.w + dx);
  }
  if (edge.includes("s")) {
    r.h = Math.max(WIN_MIN_H, start.h + dy);
  }
  if (edge.includes("w")) {
    r.w = Math.max(WIN_MIN_W, start.w - dx);
    r.x = start.x + start.w - r.w;
  }
  if (edge.includes("n")) {
    r.h = Math.max(WIN_MIN_H, start.h - dy);
    r.y = start.y + start.h - r.h;
  }
  return r;
}

const EDGES: [Edge, string][] = [
  ["n", "-top-1 inset-x-3 h-2 cursor-ns-resize"],
  ["s", "-bottom-1 inset-x-3 h-2 cursor-ns-resize"],
  ["e", "-right-1 inset-y-3 w-2 cursor-ew-resize"],
  ["w", "-left-1 inset-y-3 w-2 cursor-ew-resize"],
  ["nw", "-top-1 -left-1 size-4 cursor-nwse-resize"],
  ["se", "-right-1 -bottom-1 size-4 cursor-nwse-resize"],
  ["ne", "-top-1 -right-1 size-4 cursor-nesw-resize"],
  ["sw", "-bottom-1 -left-1 size-4 cursor-nesw-resize"],
];

/** Centered window: drag it by the header, resize it by any edge or corner. */
function FloatingNote({ note, s }: { note: Note; s: NotesState }) {
  const [rect, setRect] = useState<Rect | null>(null);
  const live = useRef<Rect | null>(null);
  live.current = rect;
  useEffect(() => {
    const saved = winOf(note.id);
    const base = defaultRect();
    setRect(
      clampRect({
        x: saved.x ?? base.x,
        y: saved.y ?? base.y,
        w: saved.w ?? base.w,
        h: saved.h ?? base.h,
      })
    );
    const onResize = () =>
      setRect((r) => (r ? clampRect(r) : r));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [note.id]);

  const begin = (edge: Edge, e: React.PointerEvent) => {
    const start = live.current;
    if (!start || e.button !== 0) {
      return;
    }
    e.preventDefault();
    const px = e.clientX;
    const py = e.clientY;
    const cursor = getComputedStyle(e.target as Element).cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = edge === "move" ? "grabbing" : cursor;
    const move = (ev: PointerEvent) =>
      setRect(clampRect(resizeRect(start, edge, ev.clientX - px, ev.clientY - py)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      const r = live.current;
      if (r) {
        saveWin(note.id, r);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  if (!rect) {
    return null;
  }
  return (
    <div
      className="fade-in fixed inset-0 z-40 animate-in bg-black/30 duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          s.closePeek();
        }
      }}
    >
      <div
        aria-label={note.title}
        aria-modal="true"
        className="zoom-in-95 fade-in absolute animate-in duration-150"
        role="dialog"
        style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      >
        <div
          className="flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-background shadow-[0_24px_80px_-12px_rgb(0_0_0/0.45)] ring-1 ring-black/5 [&_[data-drag-handle]]:cursor-grab"
          onDoubleClick={(e) => {
            const t = e.target as HTMLElement;
            if (
              t.closest("[data-drag-handle]") &&
              !t.closest("button, a, input, textarea, select")
            ) {
              const r = clampRect(defaultRect());
              setRect(r);
              saveWin(note.id, r);
            }
          }}
          onPointerDownCapture={(e) => {
            const t = e.target as HTMLElement;
            if (
              t.closest("[data-drag-handle]") &&
              !t.closest("button, a, input, textarea, select, [role='menuitem']")
            ) {
              begin("move", e);
            }
          }}
        >
          <NoteArea note={note} peek s={s} />
        </div>
        {EDGES.map(([edge, cls]) => (
          <div
            aria-hidden="true"
            className={cn("absolute z-10 touch-none", cls)}
            key={edge}
            onPointerDown={(e) => begin(edge, e)}
          />
        ))}
      </div>
    </div>
  );
}

/** The note shown over the page: side panel or floating window. */
function NotePeek({ note, s }: { note: Note; s: NotesState }) {
  const center = s.peekAs === "center";
  const [width, setWidth] = useState(PEEK_W_DEFAULT);
  useEffect(() => {
    const saved = winOf(note.id).side ?? Number(readPref(PEEK_W_KEY));
    if (saved > 0) {
      setWidth(saved);
    }
  }, [note.id]);
  const close = s.closePeek;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing =
        t?.closest("input, textarea, select, [contenteditable='true']") ??
        null;
      if (e.key === "Escape" && !typing && !e.defaultPrevented) {
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  if (center) {
    return <FloatingNote note={note} s={s} />;
  }
  return (
    <div
      aria-label={note.title}
      className="slide-in-from-right-8 fade-in fixed inset-0 z-40 flex animate-in flex-col bg-background shadow-2xl duration-200 lg:top-[var(--header-h)] lg:left-auto lg:w-[var(--peek-w)] lg:max-w-[85vw] lg:border-l"
      role="dialog"
      style={{ "--peek-w": `${width}px` } as CSSProperties}
    >
      <ResizeHandle
        defaultWidth={PEEK_W_DEFAULT}
        label="Largura do painel"
        max={1400}
        min={420}
        onWidth={(w, done) => {
          setWidth(w);
          if (done) {
            writePref(PEEK_W_KEY, String(w));
            saveWin(note.id, { side: w });
          }
        }}
        side="left"
        width={width}
      />
      <NoteArea note={note} peek s={s} />
    </div>
  );
}

function EmptyNote({
  onGraph,
  onImport,
}: {
  onGraph: () => void;
  onImport: () => void;
}) {
  return (
    <div className="hidden min-h-0 flex-col items-center justify-center gap-3 text-center text-muted-foreground lg:flex">
      <Icon className="size-10" name="IconFileText" />
      <p className="text-sm">Escolha uma nota ou crie uma nova.</p>
      <div className="flex gap-2">
        <Button onClick={onGraph} variant="outline">
          Ver o grafo das notas
        </Button>
        <Button onClick={onImport}>
          <Icon className="size-4" name="IconImport" />
          Importar do Notion
        </Button>
      </div>
    </div>
  );
}

/** Grid columns of the desktop layout (literal classes for Tailwind). */
function gridCols(list: boolean, panel: boolean) {
  if (list && panel) {
    return "lg:grid-cols-[var(--list-w)_minmax(0,1fr)] xl:grid-cols-[var(--list-w)_minmax(0,1fr)_var(--panel-w)]";
  }
  if (list) {
    return "lg:grid-cols-[var(--list-w)_minmax(0,1fr)]";
  }
  if (panel) {
    return "xl:grid-cols-[minmax(0,1fr)_var(--panel-w)]";
  }
  return "lg:grid-cols-1";
}

export function NotesPage() {
  const s = useNotesState();
  const layout = useLayoutPrefs();
  const note = s.notes.find((n) => n.id === s.activeId) ?? null;
  const peekNote = s.notes.find((n) => n.id === s.peekId) ?? null;

  const onNode = (n: GraphNode) => {
    if (n.kind === "note") {
      s.open(n.id);
    } else if (n.kind === "ghost") {
      s.openTitle(n.label);
    } else {
      s.setTag(n.label.slice(1));
      s.setView("note");
    }
  };

  if (!s.ready) {
    return (
      <div className="flex h-[60vh] items-center justify-center text-muted-foreground text-sm">
        <Spinner className="mr-2 size-4" /> Abrindo suas notas…
      </div>
    );
  }

  const graph = s.view === "graph";
  // Desktop: the list and the connections panel can be hidden (header buttons)
  const showList = layout.notesExplorer || !(note || graph);
  const showPanel = layout.notesPanel && Boolean(note) && !graph;
  return (
    <div
      className={cn(
        "-m-4 mb-[calc(-1rem-env(safe-area-inset-bottom))] grid h-[calc(100dvh-var(--header-h))] grid-cols-1 md:-m-6 md:mb-[calc(-1.5rem-env(safe-area-inset-bottom))]",
        gridCols(showList, showPanel)
      )}
      style={
        {
          "--list-w": `${layout.notesListWidth}px`,
          "--panel-w": `${layout.notesPanelWidth}px`,
        } as CSSProperties
      }
    >
      <div
        className={cn(
          "relative min-h-0 border-r p-3",
          (note || graph) && "hidden",
          (note || graph) && showList && "lg:block"
        )}
      >
        <NotesExplorer
          activeId={s.peekId ?? s.activeId}
          notes={s.notes}
          onGraph={() => s.setView("graph")}
          onImport={() => s.setTransfer(true)}
          onNew={() => {
            s.open(createNote({ content: "" }).id);
            s.changeMode("edit");
          }}
          onOpen={(id) => s.open(id)}
          onTag={s.setTag}
          tag={s.tag}
        />
        <ResizeHandle
          defaultWidth={LAYOUT_DEFAULTS.notesListWidth}
          label="Largura da lista de notas"
          max={560}
          min={200}
          onWidth={(w, done) => setLayoutPref("notesListWidth", w, done)}
          side="right"
          width={layout.notesListWidth}
        />
      </div>
      {graph ? (
        <div className="flex min-h-0 flex-col">
          <GraphView
            activeId={s.activeId}
            notes={s.notes}
            onClose={() => s.setView("note")}
            onNode={onNode}
          />
        </div>
      ) : null}
      {!graph && note ? <NoteArea note={note} s={s} /> : null}
      {graph || note ? null : (
        <EmptyNote
          onGraph={() => s.setView("graph")}
          onImport={() => s.setTransfer(true)}
        />
      )}
      {peekNote ? <NotePeek key={peekNote.id} note={peekNote} s={s} /> : null}
      <TransferSheet
        current={peekNote ?? note}
        notes={s.notes}
        onClose={() => s.setTransfer(false)}
        onOpen={s.open}
        open={s.transfer}
      />
    </div>
  );
}
