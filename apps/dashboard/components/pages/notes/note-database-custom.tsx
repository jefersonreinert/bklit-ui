"use client";

import { useMemo, useRef, useState } from "react";
import type { GeneratedBlock } from "@/lib/ai/block-writer";
import { Icon } from "@/lib/icons";
import type { CustomBlock } from "@/lib/notes/custom-block";
import {
  type Database,
  type DbView,
  listValues,
  OPTION_TYPES,
  titleColumn,
  withOption,
} from "@/lib/notes/database";
import {
  Approval,
  approve,
  BlockFrame,
  BlockStudio,
  FullScreen,
  isApproved,
  ToolButton,
  useBridge,
  type ViewBridge,
} from "./note-custom";
import type { ViewProps } from "./note-database-cells";

/**
 * Custom view (Notion-style): a database layout Claude writes. It reads
 * the view's rows (with its filters, sort and search) through casa.view,
 * can change cells and open rows, and keeps its own state in the view.
 */

const IDEAS = [
  "Cartões agrupados por status com a contagem de cada um",
  "Organograma a partir das colunas de pessoa e gestor",
  "Painel com totais e gráficos das colunas de número",
  "Kanban que muda o status ao arrastar",
  "Linha do tempo compacta pelas datas",
];

const SAMPLE_ROWS = 3;
const SAMPLE_CHARS = 80;

function rowsByName(db: Database, rows: Database["rows"]) {
  const title = titleColumn(db);
  const names = new Map(db.columns.map((c) => [c.id, c.name]));
  return rows.map((r) => ({
    id: r.id,
    pageId: r.page ?? null,
    title: title ? (r.cells[title.id] ?? "") : "",
    cells: Object.fromEntries(
      Object.entries(r.cells).map(([k, v]) => [names.get(k) ?? k, v])
    ),
  }));
}

/** What Claude needs to know about this database to write the view. */
function viewContext(db: Database, view: DbView, rows: Database["rows"]) {
  const sample = rowsByName(db, rows.slice(0, SAMPLE_ROWS)).map((r) =>
    Object.fromEntries(
      Object.entries(r.cells).map(([k, v]) => [k, v.slice(0, SAMPLE_CHARS)])
    )
  );
  return [
    `Isto é uma VISUALIZAÇÃO PERSONALIZADA da base de dados (aba "${view.name}"). Use casa.view.get() para ler as linhas e casa.view.onChange para redesenhar.`,
    `Colunas: ${db.columns
      .map(
        (c) =>
          `${c.name} [${c.type}${c.options?.length ? `: ${c.options.map((o) => o.name).join(" | ")}` : ""}]`
      )
      .join(", ")}`,
    `${db.rows.length} linhas. Exemplo: ${JSON.stringify(sample)}`,
  ].join("\n");
}

/** Sets cells by column name (new select options are added). */
function withCells(
  db: Database,
  rowId: string,
  cells: Record<string, string>
): Database | null {
  const row = db.rows.find((r) => r.id === rowId);
  if (!row) {
    return null;
  }
  let columns = db.columns;
  const next = { ...row.cells };
  for (const [name, value] of Object.entries(cells)) {
    const col = columns.find((c) => c.name === name || c.id === name);
    if (!col) {
      continue;
    }
    next[col.id] = value;
    if (OPTION_TYPES.has(col.type)) {
      const updated = listValues(value).reduce(withOption, col);
      columns = columns.map((c) => (c.id === col.id ? updated : c));
    }
  }
  return {
    ...db,
    columns,
    rows: db.rows.map((r) => (r.id === rowId ? { ...r, cells: next } : r)),
  };
}

export function CustomView({ db, view, rows, actions, onChange }: ViewProps) {
  const [studio, setStudio] = useState(false);
  const [full, setFull] = useState(false);
  const [reload, setReload] = useState(0);
  const [, setApprovedNow] = useState(0);
  const latest = useRef({ db, view, rows });
  latest.current = { db, view, rows };
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localState = useRef<{ value: unknown } | null>(null);
  const custom = view.custom;

  const setView = (patch: Partial<DbView>) => {
    const { db: d, view: v } = latest.current;
    onChange({
      ...d,
      views: d.views.map((x) => (x.id === v.id ? { ...x, ...patch } : x)),
    });
  };

  const bridge: ViewBridge = {
    get: () => {
      const { db: d, view: v, rows: r } = latest.current;
      return {
        name: v.name,
        columns: d.columns.map((c) => ({
          name: c.name,
          type: c.type,
          options: c.options?.map((o) => o.name),
        })),
        titleColumn: titleColumn(d)?.name ?? null,
        rows: rowsByName(d, r),
        totalRows: d.rows.length,
      };
    },
    update: (rowId, cells) => {
      const d = latest.current.db;
      const next = withCells(d, rowId, cells);
      if (!next) {
        return false;
      }
      const row = d.rows.find((r) => r.id === rowId);
      const title = titleColumn(d);
      const newTitle = title ? (cells[title.name] ?? cells[title.id]) : null;
      if (row?.page && newTitle) {
        actions.renameRow(row.page, newTitle);
      }
      onChange(next);
      return true;
    },
    open: (rowId) => {
      const row = latest.current.db.rows.find((r) => r.id === rowId);
      if (row?.page) {
        actions.open(row.page);
      }
    },
  };

  const block: CustomBlock = {
    id: `view:${view.id}`,
    title: view.name,
    access: custom?.access ?? [],
    code: custom?.code ?? "",
  };
  const call = useBridge(block, {
    state: () =>
      localState.current
        ? localState.current.value
        : latest.current.view.custom?.state,
    setState: (value) => {
      localState.current = { value };
      if (pending.current) {
        clearTimeout(pending.current);
      }
      pending.current = setTimeout(() => {
        const c = latest.current.view.custom;
        if (c) {
          setView({ custom: { ...c, state: value } });
        }
        localState.current = null;
      }, 500);
    },
    open: (id) => actions.open(id),
    view: bridge,
  });

  const shape = JSON.stringify([
    view.filters,
    view.sort,
    rows.length,
    db.columns.length,
  ]);
  // A new identity whenever the rows or the view's filters change
  // biome-ignore lint/correctness/useExhaustiveDependencies: deps are the trigger
  const dataVersion = useMemo(() => ({}), [db.rows, shape]);

  const studioView = studio ? (
    <BlockStudio
      context={viewContext(db, view, rows)}
      heading={`Visualização personalizada de "${view.name}"`}
      ideas={IDEAS}
      initial={
        custom?.code
          ? {
              title: view.name,
              access: custom.access,
              code: custom.code,
              lang: custom.lang,
              prompt: custom.prompt,
            }
          : undefined
      }
      noteTitle={view.name}
      onClose={() => setStudio(false)}
      onSave={(g: GeneratedBlock, prompt) => {
        approve({ id: block.id, code: g.code, access: g.access });
        setView({
          custom: {
            code: g.code,
            lang: g.lang,
            access: g.access,
            prompt,
            state: custom?.state,
          },
        });
        setStudio(false);
      }}
      saveLabel="Salvar visualização"
      view={bridge}
    />
  ) : null;

  if (!custom?.code) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
        <Icon className="size-6 text-muted-foreground" name="IconApps" />
        <p className="max-w-sm text-muted-foreground text-sm">
          Descreva como quer ver esta base e o Claude cria a visualização com os
          dados dela.
        </p>
        <button
          className="rounded-full bg-foreground px-4 py-1.5 text-background text-sm"
          onClick={() => setStudio(true)}
          type="button"
        >
          Criar com Claude
        </button>
        {studioView}
      </div>
    );
  }

  const approved = isApproved(block);
  const frame = (fill: boolean) => (
    <BlockFrame
      code={custom.code}
      dataVersion={dataVersion}
      fill={fill}
      key={`${reload}-${fill}`}
      lang={custom.lang}
      onCall={call}
      title={view.name}
    />
  );

  return (
    <div className="overflow-hidden rounded-xl border bg-card/40">
      <div className="flex items-center justify-end gap-1 border-b px-2 py-1">
        <span className="mr-auto px-1 text-muted-foreground text-xs">
          Visualização personalizada
        </span>
        <ToolButton
          icon="IconSparkle"
          label="Editar com Claude"
          onClick={() => setStudio(true)}
        />
        <ToolButton
          icon="IconArrowRotateClockwise"
          label="Recarregar"
          onClick={() => setReload((r) => r + 1)}
        />
        <ToolButton
          icon="IconExpand"
          label="Tela cheia"
          onClick={() => setFull(true)}
        />
      </div>
      {approved ? null : (
        <Approval
          block={block}
          onApprove={() => {
            approve(block);
            setApprovedNow((n) => n + 1);
          }}
        />
      )}
      {approved && !full ? frame(false) : null}
      {approved && full ? (
        <FullScreen onClose={() => setFull(false)} title={view.name}>
          {frame(true)}
        </FullScreen>
      ) : null}
      {studioView}
    </div>
  );
}
