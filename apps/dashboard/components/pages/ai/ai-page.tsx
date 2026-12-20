"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/dashboard/brand-logo";
import {
  type ServiceBrand,
  ServiceLogo,
} from "@/components/dashboard/service-logos";
import {
  speak,
  speakable,
  stopSpeaking,
} from "@/components/pages/voice/voice-engine";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { demoAnswer } from "@/lib/ai-demo";
import type { ChatStreamEvent } from "@/lib/ai-events";
import { setPreferredModel, usePreferredModel } from "@/lib/ai-model-pref";
import type { ChatModelId } from "@/lib/ai-models";
import { Icon, type IconName } from "@/lib/icons";
import { firstName, usePreferences } from "@/lib/preferences";
import { BASE_PATH } from "@/lib/use-connectors";
import { cn } from "@/lib/utils";
import { AiSharks } from "./ai-sharks";
import { type ImageAttachment, toApiImage } from "./attachments";
import { Composer, MENU_ROW, useComposerKit } from "./composer";
import { Markdown } from "./markdown";

/* -------------------------------------------------------------------------- */
/* Tipos e persistência local (conveniência por navegador)                    */
/* -------------------------------------------------------------------------- */

interface ToolUse {
  server: string;
  name: string;
  status: "running" | "done" | "error";
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Photos sent with a user message. */
  images?: ImageAttachment[];
  /** MCP tool calls made while answering (e.g. Notion search). */
  tools?: ToolUse[];
}

interface Conversation {
  id: string;
  title: string;
  model: ChatModelId;
  updatedAt: number;
  messages: ChatMessage[];
}

const STORAGE_KEY = "casa-brasa-ai-conversations";
const CLAY = "#d97757";
const API_URL = `${BASE_PATH}/api/chat/`;
/** "1" when the person chose to test without the API (no credits used). */
const DEMO_KEY = "casa-brasa-ai-demo";
/** "1" when the conversations panel is folded into a rail (desktop). */
const RAIL_KEY = "casa-brasa-ai-rail";

function saveDemo(on: boolean) {
  try {
    localStorage.setItem(DEMO_KEY, on ? "1" : "0");
  } catch {
    // storage unavailable — the choice lasts for this visit only
  }
}

const NOTION_PREFIX = /^notion-/;

const TOOL_LABELS: Record<string, string> = {
  search: "Pesquisando",
  fetch: "Lendo página",
  "create-pages": "Criando página",
  "update-page": "Editando página",
  "create-comment": "Comentando",
  "get-comments": "Lendo comentários",
  "query-data-sources": "Consultando base de dados",
  gmail_search: "Pesquisando e-mails",
  gmail_read_thread: "Lendo e-mail",
  gmail_create_draft: "Criando rascunho",
  gmail_send: "Enviando e-mail",
  gmail_organize: "Organizando e-mails",
  gmail_labels: "Organizando marcadores",
  google_apis_enabled: "Vendo as APIs do Google",
  google_api: "Usando o Google",
  drive_search: "Pesquisando no Drive",
  drive_read_file: "Lendo arquivo",
  youtube_search: "Pesquisando no YouTube",
  youtube_video: "Lendo vídeo",
  youtube_channel: "Lendo canal",
  youtube_playlist: "Lendo playlist",
  youtube_transcript: "Transcrevendo vídeo",
};

function toolLabel(name: string) {
  const short = name.replace(NOTION_PREFIX, "");
  return TOOL_LABELS[short] ?? short.replaceAll("-", " ").replaceAll("_", " ");
}

async function readNdjson(
  body: ReadableStream<Uint8Array>,
  onEvent: (e: ChatStreamEvent) => void
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer = drainLines(
      buffer + decoder.decode(value, { stream: true }),
      onEvent
    );
  }
  drainLines(`${buffer}\n`, onEvent);
}

/** Parses complete NDJSON lines and keeps the trailing partial line. */
function drainLines(buffer: string, onEvent: (e: ChatStreamEvent) => void) {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  for (const line of lines) {
    if (line.trim()) {
      try {
        onEvent(JSON.parse(line) as ChatStreamEvent);
      } catch {
        // ignore a malformed line rather than breaking the whole answer
      }
    }
  }
  return rest;
}

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Conversation[]) : [];
  } catch {
    return [];
  }
}

function saveConversations(list: Conversation[]) {
  try {
    // Full-size photos stay in memory; the saved history keeps thumbnails
    const slim = list.slice(0, 30).map((c) => ({
      ...c,
      messages: c.messages.map((m) =>
        m.images
          ? { ...m, images: m.images.map(({ id, thumb }) => ({ id, thumb })) }
          : m
      ),
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
  } catch {
    // storage unavailable (private mode) — history just won't persist
  }
}

/**
 * Messages for /api/chat. Photos of the two most recent photo messages go in
 * full size; older ones as thumbnails (keeps the request small).
 */
function toApiMessages(history: ChatMessage[]) {
  const withPhotos = history
    .map((m, i) => (m.images?.length ? i : -1))
    .filter((i) => i >= 0);
  const recent = new Set(withPhotos.slice(-2));
  return history.map((m, i) => ({
    role: m.role,
    content: m.content,
    ...(m.images?.length
      ? {
          images: m.images.map((a) =>
            toApiImage((recent.has(i) && a.full) || a.thumb)
          ),
        }
      : {}),
  }));
}

const uid = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

function greeting() {
  const h = new Date().getHours();
  if (h < 12) {
    return "Bom dia";
  }
  return h < 18 ? "Boa tarde" : "Boa noite";
}

const SUGGESTIONS: { icon: IconName; label: string; prompt: string }[] = [
  {
    icon: "IconCoins",
    label: "Analisar finanças",
    prompt:
      "Faça uma análise do resultado financeiro deste mês e diga o que devo priorizar.",
  },
  {
    icon: "IconForkKnife",
    label: "Reduzir CMV",
    prompt:
      "Quais pratos devo reajustar ou reformular para reduzir o CMV do cardápio?",
  },
  {
    icon: "IconGlass",
    label: "Carta de bebidas",
    prompt:
      "Como está a margem da carta de bebidas? Quais vinhos e coquetéis estão fora da meta?",
  },
  {
    icon: "IconPeople",
    label: "Equipe e escala",
    prompt:
      "Como está a equipe hoje? Tenho problemas de escala, ponto ou horas extras?",
  },
];

/* -------------------------------------------------------------------------- */
/* Peças visuais                                                              */
/* -------------------------------------------------------------------------- */

/** Assistant avatar: the app logo chosen in Configurações. */
function UserBubble({ message: m }: { message: ChatMessage }) {
  return (
    <div className="flex max-w-[85%] flex-col items-end gap-1.5">
      {m.images?.length ? (
        <div className="flex flex-wrap justify-end gap-1.5">
          {m.images.map((a) => (
            // biome-ignore lint/performance/noImgElement: local data URL
            <img
              alt="Imagem enviada"
              className="max-h-48 rounded-2xl border object-cover"
              height={192}
              key={a.id}
              src={a.full ?? a.thumb}
              width={192}
            />
          ))}
        </div>
      ) : null}
      {m.content ? (
        <div className="whitespace-pre-wrap rounded-[26px] bg-muted px-5 py-3.5 text-[17px] leading-relaxed">
          {m.content}
        </div>
      ) : null}
    </div>
  );
}

function Spark({
  className,
  spinning,
}: {
  className?: string;
  spinning?: boolean;
}) {
  return (
    <BrandLogo
      className={cn("rounded-md", spinning && "animate-pulse", className)}
    />
  );
}

const SERVICE_KEYS = new Set<string>([
  "notion",
  "github",
  "gmail",
  "drive",
  "youtube",
  "whatsapp",
  "telegram",
  "metatrader",
]);
const isService = (server: string): server is ServiceBrand =>
  SERVICE_KEYS.has(server);

const SERVICE_NAMES: Record<string, string> = {
  notion: "Notion",
  github: "GitHub",
  gmail: "Gmail",
  drive: "Google Drive",
  youtube: "YouTube",
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  metatrader: "MetaTrader 5",
};

/** "Usou Gmail e Notion · 3 ações ›", expandable (like Claude's tool line). */
function ToolSummary({ tools }: { tools: ToolUse[] }) {
  const [open, setOpen] = useState(false);
  const running = tools.some((t) => t.status === "running");
  const names = [
    ...new Set(tools.map((t) => SERVICE_NAMES[t.server] ?? t.server)),
  ];
  const list =
    names.length > 1
      ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`
      : (names[0] ?? "");
  return (
    <div className="mb-3">
      <button
        aria-expanded={open}
        className="flex items-center gap-1.5 text-[15px] text-muted-foreground transition-colors hover:text-foreground"
        onClick={() => setOpen((o) => !o)}
        type="button"
      >
        <span className={cn(running && "animate-pulse")}>
          {running ? `Usando ${list}…` : `Usou ${list}`}
          {` · ${tools.length} ${tools.length === 1 ? "ação" : "ações"}`}
        </span>
        <Icon
          className={cn("size-4 transition-transform", open && "rotate-90")}
          name="IconChevronRight"
        />
      </button>
      {open ? (
        <div className="mt-2">
          <ToolChips tools={tools} />
        </div>
      ) : null}
    </div>
  );
}

function ToolChips({ tools }: { tools: ToolUse[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {tools.map((t, i) => (
        <span
          className={cn(
            "flex items-center gap-1.5 rounded-full border bg-card/60 px-2.5 py-1 text-muted-foreground text-xs",
            t.status === "error" && "border-destructive/40 text-destructive"
          )}
          key={`${t.name}-${i}`}
        >
          {isService(t.server) ? (
            <ServiceLogo
              brand={t.server}
              className={cn(
                "size-3.5",
                t.status === "running" && "animate-pulse"
              )}
            />
          ) : (
            <Icon
              className={cn(
                "size-3.5",
                t.status === "running" && "animate-pulse"
              )}
              name="IconConnectors1"
            />
          )}
          {toolLabel(t.name)}
          {t.status === "done" ? (
            <Icon className="size-3" name="IconCheckmark1Small" />
          ) : null}
          {t.status === "error" ? (
            <Icon className="size-3" name="IconCrossSmall" />
          ) : null}
        </span>
      ))}
    </div>
  );
}

function MessageActions({
  content,
  onRetry,
}: {
  content: string;
  onRetry?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  const [playing, setPlaying] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked
    }
  };
  const share = async () => {
    if (navigator.share) {
      await navigator.share({ text: content }).catch(() => null);
    } else {
      await copy();
    }
  };
  const play = async () => {
    if (playing) {
      stopSpeaking();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    await speak(speakable(content)).catch(() => null);
    setPlaying(false);
  };
  useEffect(() => () => stopSpeaking(), []);
  const btn =
    "flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
  return (
    <div className="-ml-2 flex items-center gap-0.5">
      <button
        aria-label="Copiar resposta"
        className={btn}
        onClick={copy}
        type="button"
      >
        <Icon
          className="size-[18px]"
          name={copied ? "IconCheckmark1" : "IconSquareBehindSquare1"}
        />
      </button>
      <button
        aria-label="Compartilhar"
        className={btn}
        onClick={share}
        type="button"
      >
        <Icon className="size-[18px]" name="IconShareOs" />
      </button>
      <button
        aria-label={playing ? "Parar leitura" : "Ouvir resposta"}
        aria-pressed={playing}
        className={cn(btn, playing && "text-foreground")}
        onClick={play}
        type="button"
      >
        <Icon
          className="size-[18px]"
          name={playing ? "IconStop" : "IconPlay"}
        />
      </button>
      <button
        aria-label="Gostei"
        aria-pressed={vote === "up"}
        className={cn(btn, vote === "up" && "text-foreground")}
        onClick={() => setVote(vote === "up" ? null : "up")}
        type="button"
      >
        <Icon className="size-[18px]" name="IconThumbsUp" />
      </button>
      <button
        aria-label="Não gostei"
        aria-pressed={vote === "down"}
        className={cn(btn, vote === "down" && "text-foreground")}
        onClick={() => setVote(vote === "down" ? null : "down")}
        type="button"
      >
        <Icon className="size-[18px]" name="IconThumbsDown" />
      </button>
      {onRetry ? (
        <button
          aria-label="Gerar novamente"
          className={btn}
          onClick={onRetry}
          type="button"
        >
          <Icon className="size-[18px]" name="IconArrowRotateClockwise" />
        </button>
      ) : null}
    </div>
  );
}

const DAY_MS = 86_400_000;
/** The panel's own icon, uploaded by the person (kept on this device). */
const ICON_KEY = "casa-brasa-ai-icon";
const ICON_EVENT = "casa-brasa-ai-icon";

function useAiIcon() {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        setIcon(localStorage.getItem(ICON_KEY));
      } catch {
        // storage unavailable
      }
    };
    read();
    window.addEventListener(ICON_EVENT, read);
    return () => window.removeEventListener(ICON_EVENT, read);
  }, []);
  const save = (value: string | null) => {
    try {
      if (value) {
        localStorage.setItem(ICON_KEY, value);
      } else {
        localStorage.removeItem(ICON_KEY);
      }
    } catch {
      // storage full / unavailable: keep it for this visit only
    }
    setIcon(value);
    window.dispatchEvent(new Event(ICON_EVENT));
  };
  return [icon, save] as const;
}

/** Any image file -> a 128px square PNG (cropped to the centre). */
function squareIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 128;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const ctx = c.getContext("2d");
      if (!ctx) {
        reject(new Error("canvas"));
        return;
      }
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(
        img,
        (img.naturalWidth - s) / 2,
        (img.naturalHeight - s) / 2,
        s,
        s,
        0,
        0,
        size,
        size
      );
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

/** The panel icon: click to upload your own image, × to go back. */
function AiIcon({ size = "md" }: { size?: "md" | "lg" }) {
  const [icon, setIcon] = useAiIcon();
  const input = useRef<HTMLInputElement>(null);
  const box = size === "lg" ? "size-10 rounded-xl" : "size-8 rounded-xl";
  return (
    <span className="group/icon relative shrink-0">
      <button
        aria-label={icon ? "Trocar ícone" : "Enviar um ícone"}
        className={cn(
          "flex items-center justify-center overflow-hidden transition-opacity hover:opacity-85",
          box,
          icon ? "bg-foreground/[0.05]" : "bg-foreground text-background"
        )}
        onClick={() => input.current?.click()}
        title={icon ? "Trocar ícone" : "Enviar um ícone"}
        type="button"
      >
        {icon ? (
          // biome-ignore lint/performance/noImgElement: local data URL
          <img alt="" className="size-full object-cover" src={icon} />
        ) : (
          <Icon className="size-4" name="IconSparklesSoft" />
        )}
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-black/45 text-white opacity-0 transition-opacity group-hover/icon:opacity-100">
          <Icon className="size-3.5" name="IconPencil" />
        </span>
      </button>
      {icon ? (
        <button
          aria-label="Remover ícone"
          className="absolute -top-1.5 -right-1.5 hidden size-4 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm hover:text-foreground group-hover/icon:flex"
          onClick={() => setIcon(null)}
          type="button"
        >
          <Icon className="size-2.5" name="IconCrossSmall" />
        </button>
      ) : null}
      <input
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) {
            return;
          }
          try {
            setIcon(await squareIcon(file));
          } catch {
            // not an image the browser can read: keep the current icon
          }
        }}
        ref={input}
        type="file"
      />
    </span>
  );
}

/** Hoje / Ontem / Últimos 7 dias / Últimos 30 dias / Mais antigas */
function dayGroup(t: number) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = today.getTime();
  if (t >= d) {
    return "Hoje";
  }
  if (t >= d - DAY_MS) {
    return "Ontem";
  }
  if (t >= d - 7 * DAY_MS) {
    return "Últimos 7 dias";
  }
  if (t >= d - 30 * DAY_MS) {
    return "Últimos 30 dias";
  }
  return "Mais antigas";
}

function shortTime(t: number) {
  const d = new Date(t);
  return dayGroup(t) === "Hoje"
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
}

/** First line of the last message, without Markdown marks. */
function preview(c: Conversation) {
  const last = c.messages.at(-1)?.content ?? "";
  return last
    .replace(/```[\s\S]*?```/g, " código ")
    .replace(/[#>*_`~[\]()!|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 90);
}

function HistoryItem({
  c,
  active,
  onSelect,
  onDelete,
  onRename,
}: {
  c: Conversation;
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [name, setName] = useState(c.title);
  const text = preview(c);
  if (editing) {
    return (
      <form
        className="px-1 py-1"
        onSubmit={(e) => {
          e.preventDefault();
          const t = name.trim();
          if (t) {
            onRename(t.slice(0, 80));
          }
          setEditing(false);
        }}
      >
        <input
          aria-label="Nome da conversa"
          // biome-ignore lint/a11y/noAutofocus: opened on purpose to rename
          autoFocus
          className="h-9 w-full rounded-lg border bg-background px-2.5 text-sm outline-none focus:ring-2 focus:ring-foreground/10"
          onBlur={() => setEditing(false)}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setEditing(false);
            }
          }}
          value={name}
        />
      </form>
    );
  }
  return (
    <li className="group relative">
      <button
        className={cn(
          "relative flex w-full flex-col gap-0.5 rounded-xl px-3 py-2 pr-16 text-left transition-colors",
          active
            ? "bg-foreground/[0.07] text-foreground"
            : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
        )}
        onClick={onSelect}
        onDoubleClick={() => {
          setName(c.title);
          setEditing(true);
        }}
        type="button"
      >
        {active ? (
          <span className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-full bg-foreground" />
        ) : null}
        <span className="flex w-full items-baseline gap-2">
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[13.5px]",
              active ? "font-semibold" : "font-medium"
            )}
          >
            {c.title}
          </span>
          <span className="shrink-0 text-[10.5px] text-muted-foreground/80 tabular-nums group-hover:opacity-0">
            {shortTime(c.updatedAt)}
          </span>
        </span>
        {text ? (
          <span className="line-clamp-1 text-[12px] text-muted-foreground/80">
            {text}
          </span>
        ) : null}
      </button>
      <div className="absolute top-1.5 right-1.5 hidden items-center gap-0.5 group-focus-within:flex group-hover:flex">
        {confirm ? (
          <>
            <button
              className="h-6 rounded-md bg-destructive px-2 font-medium text-[11px] text-white"
              onClick={onDelete}
              type="button"
            >
              Apagar
            </button>
            <button
              aria-label="Cancelar"
              className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-background"
              onClick={() => setConfirm(false)}
              type="button"
            >
              <Icon className="size-3.5" name="IconCrossSmall" />
            </button>
          </>
        ) : (
          <>
            <button
              aria-label={`Renomear ${c.title}`}
              className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
              onClick={() => {
                setName(c.title);
                setEditing(true);
              }}
              type="button"
            >
              <Icon className="size-3.5" name="IconPencil" />
            </button>
            <button
              aria-label={`Apagar conversa ${c.title}`}
              className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
              onClick={() => setConfirm(true)}
              type="button"
            >
              <Icon className="size-3.5" name="IconTrashCan" />
            </button>
          </>
        )}
      </div>
    </li>
  );
}

function HistoryList({
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onCollapse,
}: {
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  /** desktop only: fold the panel into a thin rail */
  onCollapse?: () => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const list = q
    ? conversations.filter(
        (c) =>
          c.title.toLowerCase().includes(q) ||
          c.messages.some((m) => m.content.toLowerCase().includes(q))
      )
    : conversations;
  const groups: { label: string; items: Conversation[] }[] = [];
  for (const c of list) {
    const label = dayGroup(c.updatedAt);
    const g = groups.at(-1);
    if (g?.label === label) {
      g.items.push(c);
    } else {
      groups.push({ label, items: [c] });
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-1 pb-3">
        <AiIcon />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="font-semibold text-sm">Conversas</span>
          <span className="text-[11px] text-muted-foreground">
            {conversations.length === 1
              ? "1 conversa"
              : `${conversations.length} conversas`}
          </span>
        </span>
        {onCollapse ? (
          <button
            aria-label="Recolher painel"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
            onClick={onCollapse}
            type="button"
          >
            <Icon className="size-4" name="IconLayoutAlignLeft" />
          </button>
        ) : null}
      </div>

      <button
        className="group flex h-10 items-center gap-2.5 rounded-xl border bg-card px-3 font-medium text-sm shadow-xs transition-colors hover:bg-foreground/[0.04]"
        onClick={onNew}
        type="button"
      >
        <Icon className="size-4" name="IconEditBig" />
        Nova conversa
      </button>

      <label className="relative mt-2 block">
        <Icon
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          name="IconMagnifyingGlass"
        />
        <input
          aria-label="Buscar conversas"
          className="h-9 w-full rounded-xl bg-foreground/[0.04] pr-8 pl-9 text-sm outline-none placeholder:text-muted-foreground/70 focus:bg-background focus:ring-1 focus:ring-border"
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar conversas"
          value={query}
        />
        {query ? (
          <button
            aria-label="Limpar busca"
            className="absolute top-1/2 right-1.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
            onClick={() => setQuery("")}
            type="button"
          >
            <Icon className="size-3.5" name="IconCrossSmall" />
          </button>
        ) : null}
      </label>

      <div className="-mx-1 mt-3 min-h-0 flex-1 overflow-y-auto px-1">
        {conversations.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-foreground/[0.05]">
              <Icon
                className="size-5 text-muted-foreground"
                name="IconBubbleText"
              />
            </span>
            <p className="font-medium text-sm">Nenhuma conversa ainda</p>
            <p className="text-muted-foreground text-xs">
              Suas conversas com o assistente aparecem aqui.
            </p>
          </div>
        ) : null}
        {conversations.length > 0 && list.length === 0 ? (
          <p className="px-3 py-6 text-center text-muted-foreground text-xs">
            Nada encontrado para “{query}”.
          </p>
        ) : null}
        {groups.map((g) => (
          <section className="mb-3" key={g.label}>
            <p className="sticky top-0 z-10 bg-inherit px-3 pt-1 pb-1.5 font-medium text-[11px] text-muted-foreground/80 uppercase tracking-wider">
              {g.label}
            </p>
            <ul className="flex flex-col gap-0.5">
              {g.items.map((c) => (
                <HistoryItem
                  active={c.id === activeId}
                  c={c}
                  key={c.id}
                  onDelete={() => onDelete(c.id)}
                  onRename={(t) => onRename(c.id, t)}
                  onSelect={() => onSelect(c.id)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="mt-2 flex flex-col gap-0.5 border-t pt-2">
        <a
          className="flex h-9 items-center gap-2.5 rounded-lg px-3 text-muted-foreground text-sm hover:bg-foreground/[0.04] hover:text-foreground"
          href={`${BASE_PATH}/voz/`}
        >
          <Icon className="size-4" name="IconVoiceMid" />
          Modo voz
        </a>
        <a
          className="flex h-9 items-center gap-2.5 rounded-lg px-3 text-muted-foreground text-sm hover:bg-foreground/[0.04] hover:text-foreground"
          href={`${BASE_PATH}/conectores/`}
        >
          <Icon className="size-4" name="IconConnectors1" />
          Conectores
        </a>
      </div>
    </div>
  );
}

/** The panel folded: new chat, search and the latest chats as initials. */
function HistoryRail({
  conversations,
  activeId,
  onSelect,
  onNew,
  onExpand,
}: {
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onExpand: () => void;
}) {
  const btn =
    "flex size-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground";
  return (
    <div className="flex h-full flex-col items-center gap-1">
      <span className="mb-1">
        <AiIcon />
      </span>
      <button
        aria-label="Abrir painel"
        className={btn}
        onClick={onExpand}
        title="Abrir painel"
        type="button"
      >
        <Icon className="size-[18px]" name="IconLayoutAlignLeft" />
      </button>
      <button
        aria-label="Nova conversa"
        className={cn(btn, "border bg-card text-foreground")}
        onClick={onNew}
        title="Nova conversa"
        type="button"
      >
        <Icon className="size-[18px]" name="IconEditBig" />
      </button>
      <span className="my-2 h-px w-6 bg-border" />
      {conversations.slice(0, 8).map((c) => (
        <button
          aria-label={c.title}
          className={cn(
            "flex size-9 items-center justify-center rounded-xl font-semibold text-xs uppercase transition-colors",
            c.id === activeId
              ? "bg-foreground text-background"
              : "bg-foreground/[0.05] text-muted-foreground hover:text-foreground"
          )}
          key={c.id}
          onClick={() => onSelect(c.id)}
          title={c.title}
          type="button"
        >
          {c.title.trim().slice(0, 2)}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Página                                                                     */
/* -------------------------------------------------------------------------- */

export function AiPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const kit = useComposerKit(setDraft);
  const { attachments } = kit;
  const model = usePreferredModel();
  const setModel = setPreferredModel;
  const [streaming, setStreaming] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // desktop: the conversations panel folded into a rail (remembered)
  const [railed, setRailed] = useState(false);
  useEffect(() => {
    try {
      setRailed(localStorage.getItem(RAIL_KEY) === "1");
    } catch {
      // storage unavailable
    }
  }, []);
  const setRail = (on: boolean) => {
    setRailed(on);
    try {
      localStorage.setItem(RAIL_KEY, on ? "1" : "0");
    } catch {
      // storage unavailable
    }
  };
  const profile = usePreferences();
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Deep link from other pages: /ia/?prompt=...
    const params = new URLSearchParams(window.location.search);
    try {
      if (
        params.get("demo") === "1" ||
        localStorage.getItem(DEMO_KEY) === "1"
      ) {
        setDemoMode(true);
      }
    } catch {
      // storage unavailable
    }
    const prompt = params.get("prompt");
    if (prompt) {
      setDraft(prompt.slice(0, 2000));
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  useEffect(() => {
    setConversations(loadConversations());
  }, []);

  const activeKey = kit.connectors.join(",");

  const active = conversations.find((c) => c.id === activeId) ?? null;
  const messages = active?.messages ?? [];

  // Keep the newest tokens in view while streaming
  const lastContent = messages.at(-1)?.content;
  useEffect(() => {
    if (lastContent !== undefined) {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
    }
  }, [lastContent]);

  const updateConversation = useCallback(
    (id: string, fn: (c: Conversation) => Conversation) => {
      setConversations((prev) => {
        const next = prev
          .map((c) => (c.id === id ? fn(c) : c))
          .sort((a, b) => b.updatedAt - a.updatedAt);
        saveConversations(next);
        return next;
      });
    },
    []
  );

  const appendToAssistant = useCallback(
    (convId: string, msgId: string, chunk: string) =>
      updateConversation(convId, (c) => ({
        ...c,
        updatedAt: Date.now(),
        messages: c.messages.map((m) =>
          m.id === msgId ? { ...m, content: m.content + chunk } : m
        ),
      })),
    [updateConversation]
  );

  const updateTools = useCallback(
    (convId: string, msgId: string, fn: (tools: ToolUse[]) => ToolUse[]) =>
      updateConversation(convId, (c) => ({
        ...c,
        messages: c.messages.map((m) =>
          m.id === msgId ? { ...m, tools: fn(m.tools ?? []) } : m
        ),
      })),
    [updateConversation]
  );

  const handleEvent = useCallback(
    (convId: string, msgId: string, e: ChatStreamEvent) => {
      if (e.type === "text") {
        appendToAssistant(convId, msgId, e.text);
      } else if (e.type === "tool") {
        updateTools(convId, msgId, (t) => [
          ...t,
          { server: e.server, name: e.name, status: "running" },
        ]);
      } else if (e.type === "tool_done") {
        updateTools(convId, msgId, (t) => {
          const i = t.findIndex((x) => x.status === "running");
          return i < 0
            ? t
            : t.map((x, j) =>
                j === i ? { ...x, status: e.error ? "error" : "done" } : x
              );
        });
      } else {
        appendToAssistant(convId, msgId, `\n\n> ${e.text}\n\n`);
      }
    },
    [appendToAssistant, updateTools]
  );

  const streamDemo = useCallback(
    async (
      convId: string,
      msgId: string,
      question: string,
      signal: AbortSignal
    ) => {
      const answer = demoAnswer(question);
      const tokens = answer.match(/\S+\s*/g) ?? [answer];
      for (let i = 0; i < tokens.length; i += 3) {
        if (signal.aborted) {
          return;
        }
        appendToAssistant(convId, msgId, tokens.slice(i, i + 3).join(""));
        await new Promise((r) => setTimeout(r, 22));
      }
    },
    [appendToAssistant]
  );

  const run = useCallback(
    async (
      convId: string,
      history: ChatMessage[],
      chosenModel: ChatModelId
    ) => {
      const assistantId = uid();
      updateConversation(convId, (c) => ({
        ...c,
        messages: [
          ...history,
          { id: assistantId, role: "assistant", content: "" },
        ],
      }));
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      const question = history.at(-1)?.content ?? "";

      try {
        if (demoMode) {
          await streamDemo(convId, assistantId, question, controller.signal);
          return;
        }
        const res = await fetch(API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: chosenModel,
            messages: toApiMessages(history),
            connectors: activeKey ? activeKey.split(",") : [],
            user: { name: profile.name, role: profile.role },
          }),
          signal: controller.signal,
        });
        // No server (static build) or no API key → offline demo answers
        if ([404, 405, 501, 503].includes(res.status) || !res.body) {
          setDemoMode(true);
          await streamDemo(convId, assistantId, question, controller.signal);
          return;
        }
        if (!res.ok) {
          appendToAssistant(
            convId,
            assistantId,
            `> ⚠️ Erro ${res.status} ao falar com o assistente.`
          );
          return;
        }
        let outOfCredits = false;
        await readNdjson(res.body, (e) => {
          if (e.type === "fallback") {
            outOfCredits = true;
          } else {
            handleEvent(convId, assistantId, e);
          }
        });
        if (outOfCredits) {
          // No credits left: answer from the panel data and stay in demo mode
          setDemoMode(true);
          saveDemo(true);
          await streamDemo(convId, assistantId, question, controller.signal);
        }
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setDemoMode(true);
          await streamDemo(convId, assistantId, question, controller.signal);
        }
      } finally {
        setStreaming(false);
        abortRef.current = null;
      }
    },
    [
      appendToAssistant,
      demoMode,
      handleEvent,
      streamDemo,
      updateConversation,
      activeKey,
      profile.name,
      profile.role,
    ]
  );

  const send = useCallback(
    (text: string) => {
      const content = text.trim();
      const images = attachments;
      if (!(content || images.length) || streaming) {
        return;
      }
      const userMsg: ChatMessage = {
        id: uid(),
        role: "user",
        content,
        ...(images.length ? { images } : {}),
      };
      let convId = activeId;
      let history: ChatMessage[];
      if (active && convId) {
        history = [...active.messages, userMsg];
      } else {
        convId = uid();
        history = [userMsg];
        const conv: Conversation = {
          id: convId,
          title:
            (content.length > 48 ? `${content.slice(0, 48)}…` : content) ||
            "Imagem",
          model,
          updatedAt: Date.now(),
          messages: history,
        };
        setConversations((prev) => {
          const next = [conv, ...prev];
          saveConversations(next);
          return next;
        });
        setActiveId(convId);
      }
      setDraft("");
      kit.clear();
      // Let the new conversation land in state before streaming into it
      setTimeout(() => run(convId as string, history, model), 0);
    },
    [active, activeId, model, run, streaming, attachments, kit.clear]
  );

  const retry = () => {
    if (!active || streaming) {
      return;
    }
    let lastUser = -1;
    active.messages.forEach((m, i) => {
      if (m.role === "user") {
        lastUser = i;
      }
    });
    if (lastUser >= 0) {
      run(active.id, active.messages.slice(0, lastUser + 1), model);
    }
  };

  const toggleDemo = () => {
    setDemoMode((on) => {
      saveDemo(!on);
      return !on;
    });
  };

  const newChat = () => {
    abortRef.current?.abort();
    setActiveId(null);
    setDraft("");
    setHistoryOpen(false);
  };

  const deleteChat = (id: string) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id);
      saveConversations(next);
      return next;
    });
    if (id === activeId) {
      setActiveId(null);
    }
  };

  const connectorsMenu = kit.menu;
  const composerExtras = kit.extras;
  const composerPreview = kit.preview;

  const renameChat = (id: string, title: string) => {
    setConversations((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, title } : c));
      saveConversations(next);
      return next;
    });
  };

  const selectChat = (id: string) => {
    setActiveId(id);
    setHistoryOpen(false);
  };

  const historyProps = {
    activeId,
    conversations,
    onDelete: deleteChat,
    onNew: newChat,
    onRename: renameChat,
    onSelect: selectChat,
  };

  return (
    <div className="-m-4 flex h-[calc(100dvh-var(--header-h)-env(safe-area-inset-bottom))] md:-m-6">
      {kit.camera}
      {/* Histórico (desktop): painel completo ou recolhido */}
      <aside
        className={cn(
          "hidden shrink-0 border-r bg-foreground/[0.015] transition-[width] duration-200 xl:block",
          railed ? "w-16 px-3 py-3" : "w-72 p-3"
        )}
      >
        {railed ? (
          <HistoryRail
            activeId={activeId}
            conversations={conversations}
            onExpand={() => setRail(false)}
            onNew={newChat}
            onSelect={selectChat}
          />
        ) : (
          <HistoryList {...historyProps} onCollapse={() => setRail(true)} />
        )}
      </aside>

      {/* Histórico (mobile/tablet) */}
      <Sheet onOpenChange={setHistoryOpen} open={historyOpen}>
        <SheetContent className="acrylic w-80! bg-sidebar p-3" side="left">
          <SheetTitle className="sr-only">Conversas</SheetTitle>
          <HistoryList {...historyProps} />
        </SheetContent>
      </Sheet>

      <section className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior: botões redondos flutuantes, como no app do Claude */}
        <div className="flex h-14 shrink-0 items-center gap-2 px-3 md:px-5">
          <button
            aria-label="Conversas"
            className="acrylic flex size-11 items-center justify-center rounded-full border bg-card/80 shadow-sm xl:hidden"
            onClick={() => setHistoryOpen(true)}
            type="button"
          >
            <Icon className="size-5" name="IconBarsTwo" />
          </button>
          {/* The app header already says "Assistente IA" */}
          <p className="min-w-0 flex-1 truncate text-center font-medium text-muted-foreground text-sm">
            {[active?.title, demoMode ? "Modo demonstração" : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="acrylic flex h-11 items-center gap-1 rounded-full border bg-card/80 px-1.5 shadow-sm">
            <button
              aria-label="Nova conversa"
              className="flex size-9 items-center justify-center rounded-full hover:bg-muted"
              onClick={newChat}
              type="button"
            >
              <Icon className="size-5" name="IconEditBig" />
            </button>
            <Popover>
              <PopoverTrigger
                render={
                  <button
                    aria-label="Mais opções"
                    className="flex size-9 items-center justify-center rounded-full hover:bg-muted"
                    type="button"
                  />
                }
              >
                <Icon className="size-5" name="IconDotGrid1x3Horizontal" />
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="acrylic w-64 gap-1 p-2 backdrop-blur-xl"
              >
                <button
                  aria-pressed={demoMode}
                  className={MENU_ROW}
                  onClick={toggleDemo}
                  type="button"
                >
                  <Icon
                    className="size-5"
                    name={demoMode ? "IconCheckmark1" : "IconSparklesSoft"}
                  />
                  <span className="flex flex-col">
                    <span>
                      {demoMode ? "Modo demonstração ✓" : "Testar sem API"}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {demoMode
                        ? "Toque para voltar a usar o Claude"
                        : "Respostas com os dados do painel, sem gastar créditos"}
                    </span>
                  </span>
                </button>
                <a className={MENU_ROW} href={`${BASE_PATH}/voz/`}>
                  <Icon className="size-5" name="IconVoiceMid" />
                  Modo voz
                </a>
                <a className={MENU_ROW} href={`${BASE_PATH}/conectores/`}>
                  <Icon className="size-5" name="IconConnectors1" />
                  Conectores
                </a>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        {messages.length === 0 ? (
          /* Tela inicial: saudação no centro, caixa de mensagem embaixo */
          <div className="relative isolate flex min-h-0 flex-1 flex-col">
            <AiSharks />
            <div className="flex flex-1 items-center justify-center overflow-y-auto px-4">
              <h2
                className="flex items-center gap-3 text-center font-serif text-3xl tracking-tight md:text-4xl"
                style={{
                  fontFamily:
                    "var(--ai-font, ui-serif, Georgia, 'Times New Roman', serif)",
                }}
              >
                <Spark className="size-8 md:size-9" />
                {greeting()}, {firstName(profile.name)}
              </h2>
            </div>
            <div className="mx-auto w-full max-w-3xl px-3 pb-3 md:px-4">
              <div className="-mx-3 mb-3 flex gap-2 overflow-x-auto px-3 md:mx-0 md:flex-wrap md:justify-center md:px-0">
                {SUGGESTIONS.map((s) => (
                  <button
                    className="flex shrink-0 items-center gap-2 rounded-full border bg-card/60 px-3.5 py-2 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground"
                    key={s.label}
                    onClick={() => send(s.prompt)}
                    type="button"
                  >
                    <Icon className="size-4" name={s.icon} />
                    {s.label}
                  </button>
                ))}
              </div>
              <Composer
                autoFocus
                canSend={attachments.length > 0}
                connectors={connectorsMenu}
                extras={composerExtras}
                model={model}
                onChange={setDraft}
                onModelChange={setModel}
                onStop={() => abortRef.current?.abort()}
                onSubmit={() => send(draft)}
                preview={composerPreview}
                streaming={streaming}
                value={draft}
              />
            </div>
          </div>
        ) : (
          /* Conversa */
          <>
            <div className="flex-1 overflow-y-auto" ref={scrollRef}>
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
                {messages.map((m, idx) => {
                  const isLast = idx === messages.length - 1;
                  if (m.role === "user") {
                    return (
                      <div className="flex justify-end" key={m.id}>
                        <UserBubble message={m} />
                      </div>
                    );
                  }
                  const pending = isLast && streaming;
                  return (
                    <div className="flex gap-3" key={m.id}>
                      <Spark
                        className="mt-1 size-5"
                        spinning={pending && m.content === ""}
                      />
                      <div className="min-w-0 flex-1">
                        {m.tools?.length ? (
                          <ToolSummary tools={m.tools} />
                        ) : null}
                        {m.content === "" && !m.tools?.length ? (
                          <p className="text-muted-foreground text-sm">
                            Pensando…
                          </p>
                        ) : (
                          <div
                            className="text-[15px]"
                            style={{
                              fontFamily:
                                "var(--ai-font, ui-serif, Georgia, 'Times New Roman', serif)",
                            }}
                          >
                            <Markdown text={m.content} />
                          </div>
                        )}
                        {pending ? null : (
                          <div className="mt-2">
                            <MessageActions
                              content={m.content}
                              onRetry={isLast ? retry : undefined}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-3 md:px-4">
              <Composer
                canSend={attachments.length > 0}
                connectors={connectorsMenu}
                extras={composerExtras}
                model={model}
                onChange={setDraft}
                onModelChange={setModel}
                onStop={() => abortRef.current?.abort()}
                onSubmit={() => send(draft)}
                placeholder="Responda ao Claude…"
                preview={composerPreview}
                streaming={streaming}
                value={draft}
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
