"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Composer, useComposerKit } from "@/components/pages/ai/composer";
import { OverlayLayer } from "@/components/ui/overlay-layer";
import { Spinner } from "@/components/ui/spinner";
import { type GeneratedBlock, useBlockWriter } from "@/lib/ai/block-writer";
import { type ChatModelId, DEFAULT_MODEL } from "@/lib/ai-models";
import { Icon, type IconName } from "@/lib/icons";
import {
  ACCESS_LABEL,
  type BlockAccess,
  type BlockLang,
  type BlockTheme,
  buildSrcdoc,
  type CustomBlock,
  codeHash,
  customBlockText,
  MAX_STATE_CHARS,
  newBlockId,
  parseCustomBlock,
} from "@/lib/notes/custom-block";
import {
  findNote,
  getDatabase,
  listDatabases,
  noteSummary,
} from "@/lib/notes/custom-data";
import { currentNotes } from "@/lib/notes/db";
import { cn } from "@/lib/utils";
import { hex, useThemeKey } from "./note-code";

/**
 * Custom blocks (Notion-style): a mini app Claude writes, shown in a
 * sandboxed iframe. The iframe has its own opaque origin (no cookies,
 * storage or API of the app), no network, and reads notes only through
 * the casa bridge after the person approves what the block declares.
 */

export interface CustomBlockActions {
  /** Rewrites lines start…end of the note ("" removes the block). */
  save: (start: number, end: number, text: string) => void;
  open: (id: string) => void;
  noteTitle: string;
}

/* ------------------------------- approvals ------------------------------- */

const APPROVED_KEY = "cb-approved";

const approvalKey = (b: Pick<CustomBlock, "id" | "code" | "access">) =>
  `${b.id}:${codeHash(`${b.access.join(",")}\n${b.code}`)}`;

function approvedSet(): Set<string> {
  try {
    return new Set(
      JSON.parse(localStorage.getItem(APPROVED_KEY) ?? "[]") as string[]
    );
  } catch {
    return new Set();
  }
}

export function approve(b: Pick<CustomBlock, "id" | "code" | "access">) {
  const set = approvedSet();
  set.add(approvalKey(b));
  localStorage.setItem(APPROVED_KEY, JSON.stringify([...set].slice(-300)));
}

export const isApproved = (b: CustomBlock) =>
  b.access.length === 0 || approvedSet().has(approvalKey(b));

/* --------------------------------- frame --------------------------------- */

const THEME_VARS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "muted",
  "muted-foreground",
  "border",
  "input",
  "primary",
  "primary-foreground",
  "secondary",
  "accent",
  "accent-foreground",
  "destructive",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
];

function blockTheme(): BlockTheme {
  const vars: Record<string, string> = {};
  for (const v of THEME_VARS) {
    vars[v] = hex(`--${v}`, "#888888");
  }
  return {
    vars,
    dark: document.documentElement.classList.contains("dark"),
    font: `${getComputedStyle(document.body).fontFamily}, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`,
  };
}

type Call = (method: string, args: unknown[]) => Promise<unknown>;

/** casa.view.*: the database a custom view lives in. */
export interface ViewBridge {
  get: () => unknown;
  update: (rowId: string, cells: Record<string, string>) => boolean;
  open: (rowId: string) => void;
}

interface FrameMessage {
  casa?: number;
  id?: number;
  method?: string;
  args?: unknown[];
  height?: number;
  failure?: string;
}

/** Runs one casa.* call from the block and posts the result back. */
async function answer(win: Window, d: FrameMessage, call: Call) {
  if (typeof d.id !== "number" || typeof d.method !== "string") {
    return;
  }
  try {
    const result = await call(d.method, Array.isArray(d.args) ? d.args : []);
    win.postMessage({ casa: 1, id: d.id, result }, "*");
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    win.postMessage({ casa: 1, id: d.id, error }, "*");
  }
}

export function BlockFrame({
  code,
  title,
  onCall,
  fill = false,
  dataVersion,
  lang,
}: {
  code: string;
  title: string;
  onCall: Call;
  fill?: boolean;
  lang?: BlockLang;
  /** Changes when the data behind the block changes (casa.view.onChange). */
  dataVersion?: unknown;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [srcdoc, setSrcdoc] = useState("");
  const [height, setHeight] = useState(160);
  const [failure, setFailure] = useState("");
  const call = useRef(onCall);
  call.current = onCall;
  const themeKey = useThemeKey();

  // The document is built once per code (state changes don't reload it)
  useEffect(() => {
    setFailure("");
    setSrcdoc(buildSrcdoc(code, blockTheme(), lang));
  }, [code, lang]);

  // Data changes are announced to the running block (not on first load)
  const seenData = useRef(dataVersion);
  useEffect(() => {
    if (seenData.current !== dataVersion) {
      seenData.current = dataVersion;
      frame.current?.contentWindow?.postMessage(
        { casa: 1, event: "data" },
        "*"
      );
    }
  }, [dataVersion]);

  // Theme changes are sent to the running block
  useEffect(() => {
    if (themeKey) {
      frame.current?.contentWindow?.postMessage(
        { casa: 1, theme: blockTheme() },
        "*"
      );
    }
  }, [themeKey]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const win = frame.current?.contentWindow;
      const d = e.data as FrameMessage;
      if (!win || e.source !== win || d?.casa !== 1) {
        return;
      }
      if (typeof d.height === "number") {
        setHeight(Math.max(48, Math.min(d.height, 4000)));
      } else if (typeof d.failure === "string") {
        setFailure(d.failure.slice(0, 300));
      } else {
        answer(win, d, call.current);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <>
      {srcdoc ? (
        <iframe
          className={cn("block w-full border-0", fill && "h-full")}
          ref={frame}
          sandbox="allow-scripts allow-forms allow-modals"
          srcDoc={srcdoc}
          style={fill ? undefined : { height }}
          title={title}
        />
      ) : (
        <div className="h-40" />
      )}
      {failure ? (
        <p className="border-t px-3 py-2 text-destructive text-xs">
          Erro no bloco: {failure}
        </p>
      ) : null}
    </>
  );
}

/** Answers the block's casa.* calls, within the access it declares. */
export function useBridge(
  block: CustomBlock | GeneratedBlock,
  opts: {
    state: () => unknown;
    setState: (v: unknown) => void;
    open: (id: string) => void;
    view?: ViewBridge;
  }
): Call {
  const latest = useRef({ block, opts });
  latest.current = { block, opts };
  return useCallback(async (method, args) => {
    const { block: b, opts: o } = latest.current;
    const need = (a: BlockAccess) => {
      if (!b.access.includes(a)) {
        throw new Error(`O bloco não declarou acesso a "${a}" (ACCESS: ${a}).`);
      }
    };
    switch (method) {
      case "state.get":
        return o.state() ?? null;
      case "state.set": {
        const json = JSON.stringify(args[0] ?? null);
        if (json.length > MAX_STATE_CHARS) {
          throw new Error("Estado grande demais (máx. 50 KB).");
        }
        o.setState(JSON.parse(json));
        return true;
      }
      case "notes.list":
        need("notes");
        return currentNotes().map(noteSummary);
      case "notes.get": {
        need("notes");
        const n = findNote(args[0]);
        return n ? { ...noteSummary(n), content: n.content } : null;
      }
      case "notes.open": {
        need("notes");
        const n = findNote(args[0]);
        if (n) {
          o.open(n.id);
        }
        return Boolean(n);
      }
      case "databases.list":
        need("databases");
        return listDatabases();
      case "databases.get":
        need("databases");
        return await getDatabase(args[0]);
      case "view.get":
      case "view.update":
      case "view.open":
        return viewCall(o.view, method, args);
      default:
        throw new Error(`Função desconhecida: ${method}`);
    }
  }, []);
}

function viewCall(
  view: ViewBridge | undefined,
  method: string,
  args: unknown[]
) {
  if (!view) {
    throw new Error(
      "casa.view só existe em visualizações personalizadas de uma base."
    );
  }
  if (method === "view.get") {
    return view.get();
  }
  const rowId = String(args[0] ?? "");
  if (method === "view.open") {
    view.open(rowId);
    return true;
  }
  const raw = (args[1] ?? {}) as Record<string, unknown>;
  const cells = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, v == null ? "" : String(v)])
  );
  return view.update(rowId, cells);
}

/* --------------------------------- block --------------------------------- */

const SMALL =
  "flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

export function ToolButton({
  icon,
  label,
  onClick,
  active,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={cn(SMALL, active && "bg-muted text-foreground")}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon className="size-4" name={icon} />
    </button>
  );
}

export function Approval({
  block,
  onApprove,
}: {
  block: CustomBlock;
  onApprove: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-5 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <Icon className="size-4" name="IconShieldCheck" />
        Este bloco pede acesso para:
      </div>
      <ul className="list-disc pl-5 text-muted-foreground">
        {block.access.map((a) => (
          <li key={a}>{ACCESS_LABEL[a]}</li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs">
        Ele roda isolado, sem internet e sem acesso à sua conta. Só permita
        blocos que você criou ou em que confia.
      </p>
      <button
        className="rounded-full bg-foreground px-4 py-1.5 text-background text-sm"
        onClick={onApprove}
        type="button"
      >
        Permitir e abrir
      </button>
    </div>
  );
}

export function FullScreen({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-background">
      <div className="flex items-center gap-2 border-b px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <Icon className="size-4 text-muted-foreground" name="IconApps" />
        <span className="flex-1 truncate font-medium text-sm">{title}</span>
        <button
          className="rounded-full bg-muted px-3 py-1.5 text-sm"
          onClick={onClose}
          type="button"
        >
          Fechar
        </button>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

export function CustomBlockView({
  source,
  start,
  end,
  actions,
}: {
  source: string;
  start: number;
  end: number;
  actions?: CustomBlockActions;
}) {
  const block = parseCustomBlock(source);
  const [approved, setApproved] = useState(false);
  const [view, setView] = useState<"block" | "code">("block");
  const [full, setFull] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reload, setReload] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [codeDraft, setCodeDraft] = useState("");
  const pos = useRef({ start, end, block, actions });
  pos.current = { start, end, block, actions };
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localState = useRef<{ value: unknown } | null>(null);

  const write = useCallback((next: CustomBlock | null) => {
    const p = pos.current;
    p.actions?.save(p.start, p.end, next ? customBlockText(next) : "");
  }, []);

  const approvalId = block ? approvalKey(block) : "";
  useEffect(() => {
    const b = pos.current.block;
    if (approvalId && b) {
      setApproved(isApproved(b));
    }
  }, [approvalId]);

  const call = useBridge(block ?? { title: "", access: [], code: "" }, {
    state: () =>
      localState.current ? localState.current.value : pos.current.block?.state,
    setState: (value) => {
      localState.current = { value };
      if (pending.current) {
        clearTimeout(pending.current);
      }
      pending.current = setTimeout(() => {
        const b = pos.current.block;
        if (b && pos.current.actions) {
          write({ ...b, state: value });
        }
        localState.current = null;
      }, 500);
    },
    open: (id) => actions?.open(id),
  });

  if (!block) {
    return (
      <p className="my-4 rounded-xl border border-dashed px-4 py-3 text-muted-foreground text-sm">
        Bloco personalizado inválido (cabeçalho JSON ausente).
      </p>
    );
  }

  const frame = (fill: boolean) => (
    <BlockFrame
      code={block.code}
      fill={fill}
      key={`${reload}-${fill}`}
      lang={block.lang}
      onCall={call}
      title={block.title}
    />
  );

  return (
    <div className="not-prose my-4 overflow-hidden rounded-xl border bg-card/40">
      <div className="flex items-center gap-1 border-b px-2 py-1">
        <Icon
          className="ml-1 size-4 shrink-0 text-muted-foreground"
          name="IconApps"
        />
        <span className="min-w-0 flex-1 truncate px-1 text-muted-foreground text-xs">
          {block.title}
        </span>
        {actions ? (
          <ToolButton
            icon="IconSparkle"
            label="Editar com Claude"
            onClick={() => setEditing(true)}
          />
        ) : null}
        <ToolButton
          active={view === "code"}
          icon="IconCode"
          label="Código"
          onClick={() => {
            setCodeDraft(block.code);
            setView(view === "code" ? "block" : "code");
          }}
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
        {actions ? (
          <ToolButton
            active={confirmDelete}
            icon="IconTrashCan"
            label={confirmDelete ? "Toque de novo para apagar" : "Apagar bloco"}
            onClick={() => {
              if (confirmDelete) {
                write(null);
              } else {
                setConfirmDelete(true);
                setTimeout(() => setConfirmDelete(false), 3000);
              }
            }}
          />
        ) : null}
      </div>
      {view === "code" ? (
        <div className="flex flex-col">
          <textarea
            aria-label="Código do bloco"
            className="min-h-72 w-full resize-y bg-transparent p-3 font-mono text-[12.5px] leading-6 outline-none"
            onChange={(e) => setCodeDraft(e.target.value)}
            readOnly={!actions}
            spellCheck={false}
            value={codeDraft}
          />
          {actions ? (
            <div className="flex justify-end gap-2 border-t p-2">
              <button
                className="rounded-full px-3 py-1.5 text-sm hover:bg-muted"
                onClick={() => setView("block")}
                type="button"
              >
                Cancelar
              </button>
              <button
                className="rounded-full bg-foreground px-4 py-1.5 text-background text-sm"
                onClick={() => {
                  const next = { ...block, code: codeDraft };
                  approve(next);
                  write(next);
                  setView("block");
                }}
                type="button"
              >
                Salvar código
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {view === "block" && approved && !full ? frame(false) : null}
      {view === "block" && !approved ? (
        <Approval
          block={block}
          onApprove={() => {
            approve(block);
            setApproved(true);
          }}
        />
      ) : null}
      {full && approved ? (
        <FullScreen onClose={() => setFull(false)} title={block.title}>
          {frame(true)}
        </FullScreen>
      ) : null}
      {editing && actions ? (
        <BlockStudio
          initial={block}
          noteTitle={actions.noteTitle}
          onClose={() => setEditing(false)}
          onSave={(g, prompt) => {
            const next: CustomBlock = { ...block, ...g, lang: g.lang, prompt };
            approve(next);
            write(next);
            setEditing(false);
          }}
        />
      ) : null}
    </div>
  );
}

/* --------------------------------- studio -------------------------------- */

const IDEAS = [
  "Organograma das pessoas a partir de uma base de dados",
  "Painel com gráficos de uma base de dados",
  "Lista de tarefas com progresso que fica salva",
  "Timer pomodoro com histórico",
  "Formulário que guarda as respostas numa tabela",
  "Calculadora de custo de prato e margem",
];

function StudioPreview({
  block,
  view,
}: {
  block: GeneratedBlock;
  view?: ViewBridge;
}) {
  const [state, setState] = useState<unknown>(null);
  // The preview reads the real data but never changes it
  const call = useBridge(block, {
    state: () => state,
    setState,
    open: () => undefined,
    view: view && {
      get: view.get,
      update: () => true,
      open: () => undefined,
    },
  });
  return (
    <div className="overflow-hidden rounded-xl border bg-card/40">
      <div className="flex items-center gap-2 border-b px-3 py-1.5 text-muted-foreground text-xs">
        <Icon className="size-4" name="IconApps" />
        <span className="flex-1 truncate">{block.title}</span>
        {block.access.length > 0 ? (
          <span>Acesso: {block.access.join(", ")}</span>
        ) : null}
      </div>
      <BlockFrame
        code={block.code}
        lang={block.lang}
        onCall={call}
        title={block.title}
      />
    </div>
  );
}

/** Describe a block → Claude writes it → preview → save into the note. */
export function BlockStudio({
  initial,
  noteTitle,
  onSave,
  onClose,
  context,
  view,
  ideas = IDEAS,
  heading = "Novo bloco personalizado",
  saveLabel = "Inserir na nota",
}: {
  initial?: GeneratedBlock & { prompt?: string };
  noteTitle: string;
  onSave: (block: GeneratedBlock, prompt: string) => void;
  onClose: () => void;
  /** Extra prompt context (a custom view: its database). */
  context?: string;
  /** A custom view previews with its database. */
  view?: ViewBridge;
  ideas?: string[];
  heading?: string;
  saveLabel?: string;
}) {
  const writer = useBlockWriter();
  const [request, setRequest] = useState("");
  const kit = useComposerKit(setRequest);
  // Blocks are code: the strongest model unless another is picked
  const [model, setModel] = useState<ChatModelId>(DEFAULT_MODEL);
  const [lastPrompt, setLastPrompt] = useState(initial?.prompt ?? "");
  const [draft, setDraft] = useState<GeneratedBlock | undefined>(initial);
  const writing = writer.state.status === "writing";

  useEffect(() => {
    if (writer.state.status === "done") {
      setDraft(writer.state.block);
    }
  }, [writer.state]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !writing) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, writing]);

  const run = (text: string) => {
    const images = kit.attachments.map((a) => a.full ?? a.thumb);
    const r =
      text.trim() ||
      (images.length ? "Crie o bloco a partir da imagem anexada." : "");
    if (!r || writing) {
      return;
    }
    setLastPrompt(lastPrompt && draft ? `${lastPrompt}\n${r}` : r);
    writer.start({
      request: r,
      current: draft,
      noteTitle,
      context,
      images,
      connectors: kit.connectors,
      model,
    });
    setRequest("");
    kit.clear();
  };

  const changed = draft && draft !== initial;

  // Above the app and its assistant button; the composer's menus open
  // one layer higher
  return createPortal(
    <OverlayLayer.Provider value="z-[90]">
      <div className="fixed inset-0 z-[80] flex flex-col bg-background">
        <div className="flex items-center gap-2 border-b px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <Icon className="size-4 text-muted-foreground" name="IconApps" />
          <span className="flex-1 truncate font-medium text-sm">
            {initial ? `Editar "${initial.title}"` : heading}
          </span>
          <button
            className="rounded-full px-3 py-1.5 text-sm hover:bg-muted"
            onClick={onClose}
            type="button"
          >
            Cancelar
          </button>
          <button
            className="rounded-full bg-foreground px-4 py-1.5 text-background text-sm disabled:opacity-40"
            disabled={!changed || writing}
            onClick={() => draft && onSave(draft, lastPrompt)}
            type="button"
          >
            {initial ? "Salvar" : saveLabel}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-5">
            {draft && !writing ? (
              <StudioPreview block={draft} view={view} />
            ) : null}
            {writing && writer.state.status === "writing" ? (
              <div className="rounded-xl border bg-card/40 p-4">
                <div className="flex items-center gap-2 text-sm">
                  <Spinner className="size-4" />
                  Claude está escrevendo o bloco…
                  <span className="text-muted-foreground text-xs">
                    {writer.state.chars.toLocaleString("pt-BR")} caracteres
                  </span>
                  <button
                    className="ml-auto rounded-full bg-muted px-3 py-1 text-xs"
                    onClick={writer.stop}
                    type="button"
                  >
                    Parar
                  </button>
                </div>
                <pre className="mt-3 max-h-56 overflow-hidden whitespace-pre-wrap break-words font-mono text-[11.5px] text-muted-foreground leading-5">
                  {writer.state.preview}
                </pre>
              </div>
            ) : null}
            {writer.state.status === "error" ? (
              <p className="text-destructive text-sm">{writer.state.message}</p>
            ) : null}
            {draft || writing ? null : (
              <div className="flex flex-col gap-2">
                <p className="text-muted-foreground text-sm">
                  Descreva o bloco e o Claude escreve o código. Ele pode ler
                  suas notas e bases de dados (com sua permissão) e guardar os
                  próprios dados na nota.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ideas.map((idea) => (
                    <button
                      className="rounded-full border bg-background px-3 py-1.5 text-xs hover:bg-muted"
                      key={idea}
                      onClick={() => run(idea)}
                      type="button"
                    >
                      {idea}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="mx-auto w-full max-w-4xl shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Composer
            autoFocus={!initial}
            canSend={kit.attachments.length > 0}
            connectors={kit.menu}
            extras={kit.extras}
            idle={
              <button
                aria-label="Escreva o pedido"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background opacity-40"
                disabled
                type="button"
              >
                <Icon className="size-5" name="IconArrowUp" />
              </button>
            }
            label="Descrição do bloco"
            model={model}
            onChange={setRequest}
            onModelChange={setModel}
            onStop={writer.stop}
            onSubmit={() => run(request)}
            placeholder={
              draft
                ? "O que mudar? Ex.: adicione um filtro por setor…"
                : "Descreva o bloco, ou envie uma imagem dele…"
            }
            preview={kit.preview}
            streaming={writing}
            value={request}
          />
        </div>
        {kit.camera}
      </div>
    </OverlayLayer.Provider>,
    document.body
  );
}

/** A new block, ready to insert (approved on this device). */
export function newCustomBlockText(g: GeneratedBlock, prompt: string) {
  const block: CustomBlock = { id: newBlockId(), ...g, prompt };
  approve(block);
  return customBlockText(block);
}
