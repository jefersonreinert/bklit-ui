"use client";

/**
 * The AI composer (text box, "+" menu with photos, camera and connectors,
 * model selector, dictation), shared by the assistant and the notes'
 * custom-block studio so both look and work the same.
 */

import {
  type Dispatch,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { ServiceLogo, ServiceTile } from "@/components/dashboard/service-logos";
import {
  AiModelSelector,
  type ModelOption,
} from "@/components/ui/motion-ai-model-selector";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { CHAT_MODELS, type ChatModelId } from "@/lib/ai-models";
import { Icon } from "@/lib/icons";
import {
  BASE_PATH,
  type ConnectorsStatus,
  googleStartUrl,
  notionStartUrl,
  useConnectors,
} from "@/lib/use-connectors";
import { cn } from "@/lib/utils";
import {
  AttachmentStrip,
  CameraSheet,
  type ImageAttachment,
  imageFromFile,
  MAX_ATTACHMENTS,
  useDictation,
} from "./attachments";

export const CLAY = "#d97757";
const CONNECTOR_PREFS_KEY = "casa-brasa-ai-connectors";
const CLAUDE_PREFIX = /^Claude\s+/;
const GROQ_SUFFIX = /\s*\(Groq\)$/;
const IMAGE_EXT = /\.(heic|heif|jpe?g|png|webp|gif)$/i;

const LOGO = (f: string) =>
  `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/logos/ai/${f}.svg`;

/** Logo, capabilities and tag of each chat model, for the selector. */
const MODEL_OPTIONS: ModelOption[] = CHAT_MODELS.map((m) => {
  const groq = m.provider === "groq";
  const qwen = m.id.startsWith("qwen/");
  const caps: Record<string, ModelOption["capabilities"]> = {
    "claude-opus-5-5": ["thinking", "code", "vision", "tools"],
    "claude-sonnet-5-5": ["thinking", "code", "vision", "tools"],
    "claude-haiku-4-5": ["fast", "vision", "tools"],
    "openai/gpt-oss-120b": ["thinking", "code", "tools"],
    "openai/gpt-oss-20b": ["fast", "code"],
    "qwen/qwen3.8-27b": ["thinking", "multilingual", "code"],
  };
  let logo = "anthropic";
  if (groq) {
    logo = qwen ? "qwen" : "openai";
  }
  return {
    value: m.id,
    name: m.name.replace(GROQ_SUFFIX, ""),
    short: m.name.replace(CLAUDE_PREFIX, "").replace(GROQ_SUFFIX, ""),
    image: LOGO(logo),
    darkInvertImage: groq && !qwen,
    description: m.description,
    capabilities: caps[m.id] ?? ["thinking"],
    tag: groq ? "Groq · grátis" : undefined,
  };
});

export function ModelSelect({
  value,
  onChange,
}: {
  value: ChatModelId;
  onChange: (m: ChatModelId) => void;
}) {
  return (
    <AiModelSelector
      models={MODEL_OPTIONS}
      onValueChange={(v) => onChange(v as ChatModelId)}
      showCapabilities={false}
      suffix={(o) =>
        o.value.startsWith("claude-") && o.value !== "claude-haiku-4-5"
          ? "Médio"
          : null
      }
      value={value}
    />
  );
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  streaming,
  model,
  onModelChange,
  connectors,
  autoFocus,
  extras,
  preview,
  canSend,
  placeholder,
  idle,
  label = "Mensagem para o assistente",
}: {
  placeholder?: string;
  /** The round button with nothing typed (default: voice mode). */
  idle?: ReactNode;
  label?: string;
  connectors: ReactNode;
  /** Attach / camera / microphone buttons. */
  extras?: ReactNode;
  /** Attached photos and live dictation, above the text box. */
  preview?: ReactNode;
  /** Something besides text can be sent (photos). */
  canSend?: boolean;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  streaming: boolean;
  model: ChatModelId;
  onModelChange: (m: ChatModelId) => void;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Auto-grow up to ~8 lines
  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!streaming && (value.trim() || canSend)) {
        onSubmit();
      }
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (streaming) {
      onStop();
    } else if (value.trim() || canSend) {
      onSubmit();
    }
  };

  const ready = Boolean(value.trim() || canSend);
  const round =
    "flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity";
  let primary: ReactNode;
  if (streaming) {
    primary = (
      <button aria-label="Parar resposta" className={round} type="submit">
        <span className="size-3 rounded-[3px] bg-background" />
      </button>
    );
  } else if (ready) {
    primary = (
      <button aria-label="Enviar mensagem" className={round} type="submit">
        <Icon className="size-5" name="IconArrowUp" />
      </button>
    );
  } else {
    primary = idle ?? (
      <a aria-label="Modo voz" className={round} href={`${BASE_PATH}/voz/`}>
        <Icon className="size-5" name="IconVoiceMid" />
      </a>
    );
  }

  return (
    <form
      className="acrylic flex flex-col gap-2 rounded-[28px] border bg-card p-2.5 shadow-sm transition-shadow focus-within:shadow-md"
      onSubmit={submit}
    >
      {preview}
      <textarea
        aria-label={label}
        autoFocus={autoFocus}
        className="max-h-[220px] min-h-[48px] w-full resize-none bg-transparent px-3 pt-2 text-[17px] leading-relaxed outline-none placeholder:text-muted-foreground"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder ?? "Como posso ajudar hoje?"}
        ref={ref}
        rows={1}
        value={value}
      />
      <div className="flex min-w-0 items-center gap-1.5">
        {connectors}
        <ModelSelect onChange={onModelChange} value={model} />
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {extras}
          {primary}
        </div>
      </div>
    </form>
  );
}

export type ConnectorKey =
  | "notion"
  | "github"
  | "gmail"
  | "drive"
  | "youtube"
  | "whatsapp"
  | "telegram"
  | "metatrader";
export type ConnectorPrefs = Record<ConnectorKey, boolean>;

export const CONNECTOR_ROWS: { key: ConnectorKey; label: string }[] = [
  { key: "notion", label: "Notion" },
  { key: "github", label: "GitHub" },
  { key: "gmail", label: "Gmail" },
  { key: "drive", label: "Google Drive" },
  { key: "youtube", label: "YouTube" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "telegram", label: "Telegram" },
  { key: "metatrader", label: "MetaTrader 5" },
];

export function isConnected(
  status: ConnectorsStatus | null,
  key: ConnectorKey
) {
  if (!status) {
    return false;
  }
  if (key === "youtube") {
    return status.youtube.available || Boolean(status.google.youtube);
  }
  if (key === "whatsapp") {
    return Boolean(status.whatsapp?.available && status.whatsapp.unlocked);
  }
  if (key === "telegram") {
    return Boolean(status.telegram?.connected && status.telegram.unlocked);
  }
  if (key === "metatrader") {
    return Boolean(status.metatrader?.connected && status.metatrader.unlocked);
  }
  if (key === "github") {
    return Boolean(status.github?.connected);
  }
  return key === "notion" ? status.notion.connected : status.google.connected;
}

function connectorSubtitle(status: ConnectorsStatus | null, key: ConnectorKey) {
  if (!isConnected(status, key)) {
    return "Não conectado";
  }
  if (key === "youtube") {
    return status?.youtube.transcripts
      ? "Pesquisa e transcrição"
      : "Pesquisa (sem transcrição)";
  }
  if (key === "whatsapp") {
    return "Ler conversas";
  }
  if (key === "telegram") {
    return status?.telegram.name ?? "Conectado";
  }
  if (key === "metatrader") {
    return status?.metatrader?.name ?? "Conectado";
  }
  if (key === "github") {
    return status?.github.login ? `@${status.github.login}` : "Conectado";
  }
  return (key !== "notion" && status?.google.email) || "Conectado";
}

function connectHref(status: ConnectorsStatus | null, key: ConnectorKey) {
  const back = `${BASE_PATH}/ia/`;
  if (!status?.configured) {
    return `${BASE_PATH}/conectores/`;
  }
  if (key === "notion") {
    return notionStartUrl(back);
  }
  if (
    key === "youtube" ||
    key === "github" ||
    key === "telegram" ||
    key === "metatrader"
  ) {
    return `${BASE_PATH}/conectores/`;
  }
  if (key === "whatsapp") {
    return `${BASE_PATH}/whatsapp/`;
  }
  return status.google.available
    ? googleStartUrl(back)
    : `${BASE_PATH}/conectores/`;
}

export const MENU_ROW =
  "flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm transition-colors hover:bg-muted";

/** The composer's "+" menu: photos, camera and connectors (like Claude's app). */
export function PlusMenu({
  status,
  prefs,
  onChange,
  onFiles,
  onCamera,
}: {
  status: ConnectorsStatus | null;
  prefs: ConnectorPrefs;
  onChange: (key: ConnectorKey, on: boolean) => void;
  onFiles: (files: FileList | null) => void;
  onCamera: () => void;
}) {
  const [open, setOpen] = useState(false);
  const active = CONNECTOR_ROWS.filter(
    (r) => isConnected(status, r.key) && prefs[r.key]
  );
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <button
            aria-label="Adicionar fotos, câmera e conectores"
            className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-muted/70 text-foreground transition-colors hover:bg-muted"
            type="button"
          />
        }
      >
        <Icon className="size-5" name="IconPlusLarge" />
        {active.length > 0 ? (
          <span className="absolute -right-0.5 -bottom-0.5 flex -space-x-1">
            {active.slice(0, 3).map((r) => (
              <span
                className="flex size-4 items-center justify-center rounded-full bg-white ring-2 ring-card"
                key={r.key}
              >
                <ServiceLogo brand={r.key} className="size-2.5" />
              </span>
            ))}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="acrylic w-76 gap-1 p-2 backdrop-blur-xl"
        side="top"
      >
        <label className={cn(MENU_ROW, "cursor-pointer")}>
          <input
            accept="image/*"
            className="sr-only"
            multiple
            onChange={(e) => {
              onFiles(e.target.files);
              e.target.value = "";
              setOpen(false);
            }}
            type="file"
          />
          <Icon className="size-5" name="IconImages1" />
          Fotos e imagens
        </label>
        <button
          className={MENU_ROW}
          onClick={() => {
            setOpen(false);
            onCamera();
          }}
          type="button"
        >
          <Icon className="size-5" name="IconCamera1" />
          Câmera
        </button>
        <div className="my-1 border-t" />
        <p className="px-2 pt-1 pb-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
          Conectores
        </p>
        {CONNECTOR_ROWS.map((r) => {
          const connected = isConnected(status, r.key);
          return (
            <div className="flex items-center gap-3 px-2 py-1" key={r.key}>
              <ServiceTile brand={r.key} className="size-8 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm">{r.label}</p>
                <p className="truncate text-muted-foreground text-xs">
                  {connectorSubtitle(status, r.key)}
                </p>
              </div>
              {connected ? (
                <Switch
                  aria-label={`Usar ${r.label} nesta conversa`}
                  checked={prefs[r.key]}
                  onCheckedChange={(on) => onChange(r.key, on)}
                />
              ) : (
                <a
                  className="rounded-md border px-2 py-1 text-xs hover:bg-muted"
                  href={connectHref(status, r.key)}
                >
                  Conectar
                </a>
              )}
            </div>
          );
        })}
        <a
          className="px-2 pt-1 pb-1 text-muted-foreground text-xs underline-offset-2 hover:underline"
          href={`${BASE_PATH}/conectores/`}
        >
          Gerenciar conectores
        </a>
      </PopoverContent>
    </Popover>
  );
}

const DEFAULT_PREFS: ConnectorPrefs = {
  notion: true,
  github: true,
  gmail: true,
  drive: true,
  youtube: true,
  whatsapp: true,
  telegram: true,
  metatrader: true,
};

/**
 * Everything around the text box: attached photos, camera, dictation and the
 * connectors switched on (remembered on this device, shared by every
 * composer). Spread `menu`, `extras` and `preview` into <Composer>.
 */
export function useComposerKit(setDraft: Dispatch<SetStateAction<string>>) {
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<ConnectorPrefs>(DEFAULT_PREFS);
  const { status } = useConnectors();
  const dictation = useDictation((text) =>
    setDraft((d) => (d.trim() ? `${d.trimEnd()} ${text}` : text))
  );

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONNECTOR_PREFS_KEY);
      if (saved) {
        setPrefs((p) => ({ ...p, ...(JSON.parse(saved) as ConnectorPrefs) }));
      }
    } catch {
      // storage unavailable or corrupt — keep the defaults
    }
  }, []);

  const changePref = useCallback((key: ConnectorKey, on: boolean) => {
    setPrefs((p) => {
      const next = { ...p, [key]: on };
      try {
        localStorage.setItem(CONNECTOR_PREFS_KEY, JSON.stringify(next));
      } catch {
        // storage unavailable — preference lasts for this visit only
      }
      return next;
    });
  }, []);

  const addFiles = async (files: FileList | null) => {
    setAttachError(null);
    const room = MAX_ATTACHMENTS - attachments.length;
    const picked = Array.from(files ?? [])
      .filter((f) => f.type.startsWith("image/") || f.name.match(IMAGE_EXT))
      .slice(0, Math.max(0, room));
    if (files && files.length > picked.length) {
      setAttachError(`Até ${MAX_ATTACHMENTS} imagens por mensagem.`);
    }
    for (const file of picked) {
      try {
        const a = await imageFromFile(file);
        setAttachments((list) => [...list, a].slice(0, MAX_ATTACHMENTS));
      } catch {
        setAttachError("Não consegui abrir uma das imagens.");
      }
    }
  };

  const stopDictation = dictation.stop;
  const clear = useCallback(() => {
    setAttachments([]);
    setAttachError(null);
    stopDictation();
  }, [stopDictation]);

  const connectors = CONNECTOR_ROWS.filter(
    (r) => isConnected(status, r.key) && prefs[r.key]
  ).map((r) => r.key);

  const menu = (
    <PlusMenu
      onCamera={() => setCameraOpen(true)}
      onChange={changePref}
      onFiles={addFiles}
      prefs={prefs}
      status={status}
    />
  );

  const extras = (
    <button
      aria-label={
        dictation.listening ? "Parar o ditado" : "Ditar pelo microfone"
      }
      aria-pressed={dictation.listening}
      className={cn(
        "flex size-10 items-center justify-center rounded-full transition-colors",
        dictation.listening
          ? "animate-pulse text-white"
          : "bg-muted/70 text-foreground hover:bg-muted"
      )}
      onClick={dictation.toggle}
      style={dictation.listening ? { backgroundColor: CLAY } : undefined}
      title="Ditar pelo microfone"
      type="button"
    >
      <Icon className="size-5" name="IconMicrophone" />
    </button>
  );

  const preview = (
    <>
      <AttachmentStrip
        items={attachments}
        onRemove={(id) => setAttachments((l) => l.filter((a) => a.id !== id))}
      />
      {dictation.listening ? (
        <p className="flex items-center gap-2 px-1.5 text-muted-foreground text-xs">
          <span
            className="size-2 animate-pulse rounded-full"
            style={{ backgroundColor: CLAY }}
          />
          {dictation.interim || "Ouvindo… fale normalmente"}
        </p>
      ) : null}
      {dictation.error || attachError ? (
        <p className="px-1.5 text-destructive text-xs">
          {dictation.error ?? attachError}
        </p>
      ) : null}
    </>
  );

  const camera = cameraOpen ? (
    <CameraSheet
      onCapture={(a) =>
        setAttachments((l) => [...l, a].slice(0, MAX_ATTACHMENTS))
      }
      onClose={() => setCameraOpen(false)}
    />
  ) : null;

  return {
    attachments,
    clear,
    connectors,
    dictation,
    menu,
    extras,
    preview,
    camera,
  };
}
