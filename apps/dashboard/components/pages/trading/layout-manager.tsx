"use client";

import { useEffect, useRef, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Icon } from "@/lib/icons";
import {
  getGrid,
  getLayouts,
  type SavedLayout,
  updateGrid,
  updateLayouts,
  useLayouts,
} from "@/lib/markets/chart-extras";
import {
  labelOf,
  setDrawings,
  setSymbol,
  setTimeframe,
  updateSettings,
  useTrading,
} from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { downloadBlob, FloatingMenu, type MenuEntry, toast } from "./chart-menus";

/**
 * Saved chart layouts (TradingView's "Save / Load layout"), on this device:
 * symbol, interval, chart settings, the multi-chart grid and the drawings of
 * its symbols. Save (Ctrl+S), save as, rename, copy, open, delete, export /
 * import as a file, and autosave.
 */

type Trading = ReturnType<typeof useTrading>;

function snapshot(data: Trading, name: string, id?: string): SavedLayout {
  const grid = getGrid();
  const symbols = new Set([data.symbol, ...grid.panes.map((p) => p.symbol)]);
  const drawings: SavedLayout["drawings"] = {};
  for (const s of symbols) {
    if (data.drawings[s]?.length) {
      drawings[s] = data.drawings[s];
    }
  }
  return {
    id: id ?? crypto.randomUUID(),
    name,
    savedAt: Date.now(),
    symbol: data.symbol,
    tf: data.tf,
    grid,
    settings: data.settings,
    drawings,
  };
}

function apply(l: SavedLayout) {
  setSymbol(l.symbol);
  setTimeframe(l.tf);
  if (l.settings) {
    updateSettings(l.settings);
  }
  if (l.grid) {
    updateGrid(l.grid);
  }
  for (const [s, list] of Object.entries(l.drawings ?? {})) {
    setDrawings(s, list);
  }
  updateLayouts((st) => ({ ...st, current: l.id }));
}

export function useLayoutActions() {
  const data = useTrading();
  const st = useLayouts();
  const current = st.list.find((l) => l.id === st.current) ?? null;

  const saveAs = (name: string) => {
    const l = snapshot(data, name.trim() || defaultName(data));
    updateLayouts((s) => ({ ...s, list: [l, ...s.list], current: l.id }));
    toast(`Layout "${l.name}" salvo`, "ok");
  };
  const save = () => {
    if (!current) {
      saveAs(defaultName(data));
      return;
    }
    const l = snapshot(data, current.name, current.id);
    updateLayouts((s) => ({
      ...s,
      list: s.list.map((x) => (x.id === l.id ? l : x)),
    }));
    toast(`Layout "${l.name}" salvo`, "ok");
  };
  const rename = (id: string, name: string) =>
    updateLayouts((s) => ({
      ...s,
      list: s.list.map((x) => (x.id === id ? { ...x, name: name.trim() || x.name } : x)),
    }));
  const duplicate = (id: string) => {
    const src = getLayouts().list.find((x) => x.id === id);
    if (!src) {
      return;
    }
    const copy = { ...src, id: crypto.randomUUID(), name: `${src.name} (cópia)`, savedAt: Date.now() };
    updateLayouts((s) => ({ ...s, list: [copy, ...s.list] }));
    toast(`Cópia criada: "${copy.name}"`, "ok");
  };
  const remove = (id: string) => {
    const gone = getLayouts().list.find((x) => x.id === id);
    updateLayouts((s) => ({
      ...s,
      list: s.list.filter((x) => x.id !== id),
      current: s.current === id ? null : s.current,
    }));
    if (gone) {
      toast(`Layout "${gone.name}" excluído`, "info", {
        label: "Desfazer",
        onClick: () => updateLayouts((s) => ({ ...s, list: [gone, ...s.list] })),
      });
    }
  };
  const open = (id: string) => {
    const l = getLayouts().list.find((x) => x.id === id);
    if (l) {
      apply(l);
      toast(`Layout "${l.name}" aberto`, "ok");
    }
  };
  const fresh = () => {
    updateLayouts((s) => ({ ...s, current: null }));
    updateGrid({ layout: "1", panes: [] });
    toast("Novo layout (ainda não salvo)");
  };
  const exportFile = (id?: string) => {
    const l = id ? getLayouts().list.find((x) => x.id === id) : snapshot(data, current?.name ?? defaultName(data));
    if (!l) {
      return;
    }
    const blob = new Blob([JSON.stringify({ app: "casa-brasa-layout", v: 1, layout: l }, null, 2)], { type: "application/json" });
    downloadBlob(blob, `${l.name.replace(/[^\w\- ]+/g, "").trim() || "layout"}.json`);
  };
  const importFile = (file: File) => {
    file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text) as { layout?: SavedLayout };
        const l = parsed.layout;
        if (!(l && typeof l.symbol === "string" && typeof l.tf === "string")) {
          throw new Error("arquivo inválido");
        }
        const copy = { ...l, id: crypto.randomUUID(), savedAt: Date.now() };
        updateLayouts((s) => ({ ...s, list: [copy, ...s.list] }));
        toast(`Layout "${copy.name}" importado`, "ok", { label: "Abrir", onClick: () => apply(copy) });
      })
      .catch((e: unknown) => toast(`Não foi possível importar: ${e instanceof Error ? e.message : e}`, "warn"));
  };
  const saveQuiet = () => {
    if (current) {
      const l = snapshot(data, current.name, current.id);
      updateLayouts((s) => ({ ...s, list: s.list.map((x) => (x.id === l.id ? l : x)) }));
    }
  };
  const setAutosave = (on: boolean) => updateLayouts((s) => ({ ...s, autosave: on }));
  return { st, current, save, saveQuiet, saveAs, rename, duplicate, remove, open, fresh, exportFile, importFile, setAutosave };
}

const defaultName = (d: Trading) =>
  `${labelOf(d.symbol)} ${d.tf} · ${new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "short" })}`;

/** Ctrl+S saves; autosave every minute when it's on. */
export function useLayoutShortcuts(
  save: () => void,
  saveQuiet: () => void,
  autosave: boolean,
  current: string | null
) {
  const ref = useRef({ save, saveQuiet });
  ref.current = { save, saveQuiet };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        ref.current.save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!(autosave && current)) {
      return;
    }
    const id = setInterval(() => ref.current.saveQuiet(), 60_000);
    return () => clearInterval(id);
  }, [autosave, current]);
}

/** Top bar: the layout's name with the save / load menu. */
export function LayoutMenuButton({ onManage }: { onManage: () => void }) {
  const a = useLayoutActions();
  useLayoutShortcuts(a.save, a.saveQuiet, a.st.autosave, a.st.current);
  const btn = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [name, setName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (rect) {
      setName(a.current?.name ?? "");
    }
  }, [rect, a.current?.name]);
  const recent = a.st.list.filter((l) => l.id !== a.st.current).slice(0, 6);
  const entries: MenuEntry[] = [
    {
      kind: "custom",
      node: (
        <form
          className="flex items-center gap-1.5 p-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (a.current) {
              a.rename(a.current.id, name);
              toast("Layout renomeado", "ok");
            } else {
              a.saveAs(name);
            }
            setRect(null);
          }}
        >
          <input
            className="h-8 min-w-0 flex-1 rounded-lg border bg-transparent px-2.5 text-[13px] outline-none focus:ring-2 focus:ring-ring"
            onChange={(e) => setName(e.target.value)}
            placeholder={a.current ? "Nome do layout" : "Nome para salvar…"}
            value={name}
          />
          <button className="h-8 rounded-lg bg-foreground px-3 font-medium text-[12px] text-background" type="submit">
            {a.current ? "Renomear" : "Salvar"}
          </button>
        </form>
      ),
    },
    { label: "Salvar layout", icon: "IconCloudUpload", hint: "Ctrl+S", onClick: a.save },
    { label: "Salvar como novo", icon: "IconBookmarkPlus", onClick: () => a.saveAs(name || (a.current ? `${a.current.name} 2` : "")) },
    { label: "Fazer uma cópia", icon: "IconSquareBehindSquare1", disabled: !a.current, onClick: () => a.current && a.duplicate(a.current.id) },
    { label: "Novo layout", icon: "IconPlusMedium", onClick: a.fresh },
    { kind: "sep" },
    {
      label: "Abrir layout",
      icon: "IconFolder1",
      disabled: a.st.list.length === 0,
      submenu:
        a.st.list.length === 0
          ? [{ kind: "label", label: "Nenhum layout salvo" }]
          : a.st.list.map((l) => ({
              label: l.name,
              checked: l.id === a.st.current,
              hint: new Date(l.savedAt).toLocaleDateString("pt-BR", { day: "numeric", month: "short" }),
              onClick: () => a.open(l.id),
            })),
    },
    ...(recent.length > 0
      ? ([
          { kind: "label", label: "Recentes" },
          ...recent.slice(0, 3).map((l) => ({ label: l.name, icon: "IconClock" as const, onClick: () => a.open(l.id) })),
        ] as MenuEntry[])
      : []),
    { label: "Gerenciar layouts…", icon: "IconFolders", onClick: onManage },
    { kind: "sep" },
    { label: "Exportar arquivo (.json)", icon: "IconFileDownload", onClick: () => a.exportFile(a.current?.id) },
    { label: "Importar arquivo…", icon: "IconFolderUpload", onClick: () => fileRef.current?.click() },
    {
      label: "Auto-salvar a cada minuto",
      icon: "IconArrowsRepeatCircle",
      checked: a.st.autosave,
      keepOpen: true,
      onClick: () => a.setAutosave(!a.st.autosave),
    },
  ];
  return (
    <>
      <button
        className="flex h-8 max-w-44 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-foreground/85 transition-colors hover:bg-foreground/10 hover:text-foreground"
        onClick={() => setRect(rect ? null : (btn.current?.getBoundingClientRect() ?? null))}
        ref={btn}
        title="Salvar e abrir layouts (Ctrl+S salva)"
        type="button"
      >
        <Icon className="size-[18px] shrink-0" name="IconFolder1" />
        <span className="hidden truncate xl:inline">{a.current?.name ?? "Sem título"}</span>
        <Icon className="size-3 shrink-0 -rotate-90 text-muted-foreground" name="IconChevronLeft" />
      </button>
      <input
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            a.importFile(f);
          }
          e.target.value = "";
        }}
        ref={fileRef}
        type="file"
      />
      {rect ? (
        <FloatingMenu entries={entries} onClose={() => setRect(null)} where={{ rect }} width={280} />
      ) : null}
    </>
  );
}

/** Full list (phones and "Gerenciar layouts…"). */
export function LayoutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const a = useLayoutActions();
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const list = a.st.list.filter((l) => l.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={open}>
      <SheetContent className="chart-menu w-full gap-0 p-0 sm:max-w-md" side="right">
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle className="flex items-center gap-2">
            <Icon className="size-5" name="IconFolders" />
            Layouts de gráfico
          </SheetTitle>
        </SheetHeader>
        <div className="grid grid-cols-2 gap-2 border-b p-4">
          <button className="flex items-center justify-center gap-2 rounded-xl bg-foreground py-2.5 font-medium text-background text-sm" onClick={a.save} type="button">
            <Icon className="size-4" name="IconCloudUpload" />
            {a.current ? "Salvar" : "Salvar atual"}
          </button>
          <button className="flex items-center justify-center gap-2 rounded-xl bg-muted py-2.5 text-sm" onClick={a.fresh} type="button">
            <Icon className="size-4" name="IconPlusMedium" />
            Novo
          </button>
          <button className="flex items-center justify-center gap-2 rounded-xl bg-muted py-2.5 text-sm" onClick={() => fileRef.current?.click()} type="button">
            <Icon className="size-4" name="IconFolderUpload" />
            Importar
          </button>
          <button className="flex items-center justify-center gap-2 rounded-xl bg-muted py-2.5 text-sm" onClick={() => a.exportFile(a.current?.id)} type="button">
            <Icon className="size-4" name="IconFileDownload" />
            Exportar
          </button>
          <input
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                a.importFile(f);
              }
              e.target.value = "";
            }}
            ref={fileRef}
            type="file"
          />
        </div>
        <div className="px-4 pt-3">
          <input
            className="h-9 w-full rounded-lg border bg-transparent px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar layout…"
            value={q}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {list.length === 0 ? (
            <p className="px-3 py-8 text-center text-muted-foreground text-sm">
              {a.st.list.length === 0 ? "Nenhum layout salvo ainda. Arrume o gráfico e toque em Salvar." : "Nada encontrado."}
            </p>
          ) : (
            list.map((l) => (
              <div className={cn("group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-muted/60", l.id === a.st.current && "bg-muted")} key={l.id}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.06] font-semibold text-[11px]">
                  {l.grid?.layout && l.grid.layout !== "1" ? `${l.grid.panes.length + 1}×` : l.tf}
                </span>
                {editing === l.id ? (
                  <form
                    className="min-w-0 flex-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      a.rename(l.id, text);
                      setEditing(null);
                    }}
                  >
                    <input
                      autoFocus
                      className="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none"
                      onBlur={() => {
                        a.rename(l.id, text);
                        setEditing(null);
                      }}
                      onChange={(e) => setText(e.target.value)}
                      value={text}
                    />
                  </form>
                ) : (
                  <button className="min-w-0 flex-1 text-left" onClick={() => { a.open(l.id); onClose(); }} type="button">
                    <span className="block truncate font-medium text-sm">{l.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {labelOf(l.symbol)} · {l.tf} · {Object.values(l.drawings ?? {}).reduce((n, d) => n + d.length, 0)} desenhos ·{" "}
                      {new Date(l.savedAt).toLocaleString("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </button>
                )}
                <div className="flex opacity-0 transition-opacity group-hover:opacity-100">
                  <IconBtn icon="IconPencil" label="Renomear" onClick={() => { setText(l.name); setEditing(l.id); }} />
                  <IconBtn icon="IconSquareBehindSquare1" label="Fazer cópia" onClick={() => a.duplicate(l.id)} />
                  <IconBtn icon="IconFileDownload" label="Exportar" onClick={() => a.exportFile(l.id)} />
                  <IconBtn danger icon="IconTrashCan" label="Excluir" onClick={() => a.remove(l.id)} />
                </div>
              </div>
            ))
          )}
        </div>
        <label className="flex items-center justify-between border-t px-5 py-3 text-sm">
          <span>
            Auto-salvar
            <span className="block text-[11px] text-muted-foreground">Salva o layout aberto a cada minuto</span>
          </span>
          <input checked={a.st.autosave} className="size-4 accent-foreground" onChange={(e) => a.setAutosave(e.target.checked)} type="checkbox" />
        </label>
      </SheetContent>
    </Sheet>
  );
}

function IconBtn({ icon, label, onClick, danger }: { icon: "IconPencil" | "IconSquareBehindSquare1" | "IconFileDownload" | "IconTrashCan"; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      aria-label={label}
      className={cn("flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-background", danger ? "hover:text-destructive" : "hover:text-foreground")}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon className="size-4" name={icon} />
    </button>
  );
}
