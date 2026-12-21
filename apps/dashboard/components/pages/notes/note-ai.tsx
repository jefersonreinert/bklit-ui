"use client";


import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useEffect, useState } from "react";
import { AiMascot } from "@/components/dashboard/ai-mascot";
import { SelectField } from "@/components/ui/select-field";
import type { WriteMode, WriterState } from "@/lib/ai/live-writer";
import { setPreferredModel, usePreferredModel } from "@/lib/ai-model-pref";
import { CHAT_MODELS, type ChatModelId } from "@/lib/ai-models";
import { Icon } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { AssetPanel } from "./note-assets";

/** Floating "write with AI" bar for a note: prompt, quick asks, live status. */

const QUICK: {
  label: string;
  prompt: string;
  mode: WriteMode;
  /** Only writes text: skip the "understand the request" step. */
  direct?: boolean;
  /** Opens the icon/cover picker (upload, library, logos) instead. */
  picker?: boolean;
}[] = [
  {
    label: "Ícone e capa",
    picker: true,
    prompt:
      "Escolha um ícone (emoji) e uma capa em degradê que combinem com o assunto desta página.",
    mode: "append",
  },
  {
    label: "Criar banco de dados",
    prompt:
      "Crie um banco de dados útil para o assunto desta página, com colunas de tipos adequados (status, datas, números, fórmulas quando fizer sentido), algumas linhas de exemplo e as visualizações que ajudarem (tabela, quadro, calendário ou gráfico).",
    mode: "append",
  },
  {
    label: "Continuar escrevendo",
    prompt: "Continue a nota de forma natural.",
    mode: "append",
    direct: true,
  },
  {
    label: "Resumir",
    prompt: "Escreva um resumo curto da nota em tópicos.",
    mode: "append",
    direct: true,
  },
  {
    label: "Organizar",
    prompt:
      "Reorganize toda a nota com títulos, tópicos e uma tabela quando fizer sentido, sem perder informação.",
    mode: "replace",
    direct: true,
  },
  {
    label: "Vendas da semana",
    prompt:
      "Escreva um relatório das vendas da semana com os números do POS, um gráfico e 3 recomendações.",
    mode: "append",
    direct: true,
  },
  {
    label: "E-mails de hoje",
    prompt:
      "Leia meus e-mails de hoje no Gmail e escreva um resumo com o que precisa de resposta.",
    mode: "append",
    direct: true,
  },
  {
    label: "Minhas finanças",
    prompt:
      "Analise minhas finanças pessoais deste mês e escreva um resumo com gráfico por categoria.",
    mode: "append",
    direct: true,
  },
];

const CLAY = "#d97757";

function statusText(state: WriterState) {
  if (state.status === "thinking") {
    return state.tool ? `Consultando ${state.tool}…` : "Pensando…";
  }
  if (state.status === "writing") {
    return state.tool ? `Consultando ${state.tool}…` : "Escrevendo…";
  }
  return "";
}

/** "Ícone e capa": upload, library, logos, emojis, gradients — or let the AI pick. */
function IconCoverPicker({
  kind,
  assets,
  onKind,
  onClose,
  onDone,
  onAi,
}: {
  kind: "icon" | "cover";
  assets: {
    icon?: string;
    cover?: string;
    onPick: (kind: "icon" | "cover", value: string | undefined) => void;
  };
  onKind: (k: "icon" | "cover") => void;
  onClose: () => void;
  onDone: () => void;
  onAi: () => void;
}) {
  return (
    <div className="flex flex-col gap-2.5 px-1 pt-1">
      <div className="flex items-center gap-1.5">
        <button
          aria-label="Voltar"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted/70 hover:bg-muted"
          onClick={onClose}
          type="button"
        >
          <Icon className="size-4" name="IconChevronLeft" />
        </button>
        <div className="flex rounded-full bg-muted/70 p-0.5 text-xs">
          {(
            [
              ["icon", "Ícone"],
              ["cover", "Capa"],
            ] as const
          ).map(([id, label]) => (
            <button
              aria-pressed={kind === id}
              className={cn(
                "rounded-full px-3 py-1.5",
                kind === id ? "bg-card shadow-sm" : "text-muted-foreground"
              )}
              key={id}
              onClick={() => onKind(id)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
        <button
          className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-xs hover:bg-muted"
          onClick={onAi}
          type="button"
        >
          <Icon className="size-3.5" name="IconSparkle" />
          Deixar a IA escolher
        </button>
      </div>
      <AssetPanel
        className="h-[min(52vh,420px)]"
        hasValue={Boolean(kind === "icon" ? assets.icon : assets.cover)}
        key={kind}
        mode={kind}
        onPick={(v) => {
          assets.onPick(kind, v);
          // icon chosen → on to the cover; cover chosen → done
          if (kind === "icon") {
            onKind("cover");
          } else {
            onDone();
          }
        }}
      />
    </div>
  );
}

export interface AiNotice {
  text: string;
  /** Problems with part of the request. */
  warning?: string;
  onUndo?: () => void;
}

export function NoteAiBar({
  state,
  onStart,
  onStop,
  onCustomBlock,
  notice,
  onDismiss,
  assets,
}: {
  state: WriterState;
  /** Opens the custom block studio (Claude writes a mini app). */
  onCustomBlock?: () => void;
  /** `direct` = just write text (no page actions). */
  onStart: (instruction: string, mode: WriteMode, direct?: boolean) => void;
  onStop: () => void;
  /** What the AI just did, with undo. */
  notice?: AiNotice | null;
  onDismiss?: () => void;
  /** The page's icon/cover, for the picker chip. */
  assets?: {
    icon?: string;
    cover?: string;
    onPick: (kind: "icon" | "cover", value: string | undefined) => void;
  };
}) {
  const [picker, setPicker] = useState<"icon" | "cover" | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<WriteMode>("append");
  const busy = state.status === "thinking" || state.status === "writing";
  const model = usePreferredModel();
  // Errors reopen the box so the message is visible
  useEffect(() => {
    if (state.status === "error") {
      setOpen(true);
    }
  }, [state.status]);
  const run = (instruction: string, m: WriteMode, direct?: boolean) => {
    setOpen(false);
    onStart(instruction, m, direct);
  };
  // The notice fades away by itself
  useEffect(() => {
    if (!notice) {
      return;
    }
    const t = setTimeout(() => onDismiss?.(), 12_000);
    return () => clearTimeout(t);
  }, [notice, onDismiss]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim()) {
      return;
    }
    run(text.trim(), mode);
    setText("");
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <AnimatePresence initial={false} mode="wait">
        {busy ? (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="pointer-events-auto flex items-center gap-3 rounded-full border bg-popover py-1.5 pr-1.5 pl-2 shadow-lg backdrop-blur-xl"
            exit={{ opacity: 0, y: 8 }}
            initial={{ opacity: 0, y: 8 }}
            key="busy"
          >
            <AiMascot className="size-8" />
            <span className="text-sm">{statusText(state)}</span>
            <button
              aria-label="Parar"
              className="flex size-9 items-center justify-center rounded-full bg-foreground text-background"
              onClick={onStop}
              type="button"
            >
              <Icon className="size-4" name="IconStop" />
            </button>
          </motion.div>
        ) : null}
        {!busy && open ? (
          <motion.form
            animate={{ opacity: 1, y: 0 }}
            className="pointer-events-auto flex w-full max-w-2xl flex-col gap-2 rounded-[28px] border bg-popover p-2.5 shadow-2xl backdrop-blur-xl"
            exit={{ opacity: 0, y: 8 }}
            initial={{ opacity: 0, y: 8 }}
            key="form"
            onSubmit={submit}
          >
            {state.status === "error" ? (
              <p className="px-2 pt-1 text-destructive text-sm">
                {state.message}
              </p>
            ) : null}
            {picker && assets ? (
              <IconCoverPicker
                assets={assets}
                kind={picker}
                onAi={() => {
                  setPicker(null);
                  const q = QUICK.find((x) => x.picker);
                  if (q) {
                    run(q.prompt, q.mode);
                  }
                }}
                onClose={() => setPicker(null)}
                onDone={() => {
                  setPicker(null);
                  setOpen(false);
                }}
                onKind={setPicker}
              />
            ) : null}
            <div
              className={cn(
                "flex gap-1.5 overflow-x-auto px-1 pt-1 pb-0.5",
                picker && "hidden"
              )}
            >
              {onCustomBlock ? (
                <button
                  className="flex shrink-0 items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-xs transition-colors hover:bg-muted"
                  onClick={() => {
                    setOpen(false);
                    onCustomBlock();
                  }}
                  type="button"
                >
                  <Icon className="size-3.5" name="IconApps" />
                  Bloco personalizado
                </button>
              ) : null}
              {QUICK.map((q) => (
                <button
                  className="shrink-0 rounded-full border bg-background px-3 py-1.5 text-xs transition-colors hover:bg-muted"
                  key={q.label}
                  onClick={() =>
                    q.picker && assets
                      ? setPicker("icon")
                      : run(q.prompt, q.mode, q.direct)
                  }
                  type="button"
                >
                  {q.label}
                </button>
              ))}
            </div>
            <textarea
              aria-label="Pedido para a IA"
              className={cn(
                "field-sizing-content max-h-40 min-h-11 w-full resize-none bg-transparent px-3 pt-1 text-[16px] leading-relaxed outline-none placeholder:text-muted-foreground",
                picker && "hidden"
              )}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  submit();
                }
                if (e.key === "Escape") {
                  setOpen(false);
                }
              }}
              placeholder="Peça qualquer coisa: escrever, trocar ícone ou capa, editar o banco de dados, criar visualizações…"
              ref={(el) => {
                if (!picker) {
                  el?.focus();
                }
              }}
              rows={1}
              value={text}
            />
            <div className={cn("flex items-center gap-1.5", picker && "hidden")}>
              <button
                aria-label="Fechar"
                className="flex size-9 items-center justify-center rounded-full bg-muted/70 hover:bg-muted"
                onClick={() => setOpen(false)}
                type="button"
              >
                <Icon className="size-4" name="IconCrossSmall" />
              </button>
              <div className="flex rounded-full bg-muted/70 p-0.5 text-xs">
                {(
                  [
                    ["append", "Acrescentar"],
                    ["replace", "Reescrever"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    aria-pressed={mode === id}
                    className={cn(
                      "rounded-full px-3 py-1.5",
                      mode === id
                        ? "bg-card shadow-sm"
                        : "text-muted-foreground"
                    )}
                    key={id}
                    onClick={() => setMode(id)}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <SelectField
                aria-label="Modelo da IA"
                className="h-9 min-w-0 max-w-36 truncate rounded-full bg-muted/70 px-3 text-xs outline-none"
                onChange={(e) =>
                  setPreferredModel(e.target.value as ChatModelId)
                }
                value={model}
              >
                {CHAT_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name.replace("Claude ", "")}
                  </option>
                ))}
              </SelectField>
              <button
                aria-label="Escrever"
                className="ml-auto flex size-10 items-center justify-center rounded-full text-white disabled:opacity-40"
                disabled={!text.trim()}
                style={{ backgroundColor: CLAY }}
                type="submit"
              >
                <Icon className="size-5" name="IconArrowUp" />
              </button>
            </div>
          </motion.form>
        ) : null}
        {!(busy || open) && notice ? (
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="pointer-events-auto flex max-w-[min(42rem,100%)] items-center gap-2 rounded-full border bg-popover py-1.5 pr-1.5 pl-3 text-sm shadow-lg backdrop-blur-xl"
            exit={{ opacity: 0, y: 8 }}
            initial={{ opacity: 0, y: 8 }}
            key="notice"
          >
            <Icon
              className="size-4 shrink-0"
              name="IconCheckmark2Small"
              style={{ color: CLAY }}
            />
            <span className="min-w-0 truncate" title={notice.text}>
              {notice.text}
            </span>
            {notice.warning ? (
              <span
                className="shrink-0 text-destructive text-xs"
                title={notice.warning}
              >
                (com avisos)
              </span>
            ) : null}
            {notice.onUndo ? (
              <button
                className="flex shrink-0 items-center gap-1 rounded-full bg-muted/70 px-3 py-1.5 text-xs hover:bg-muted"
                onClick={() => {
                  notice.onUndo?.();
                  onDismiss?.();
                }}
                type="button"
              >
                <Icon className="size-3.5" name="IconArrowUndoUp" />
                Desfazer
              </button>
            ) : null}
            <button
              className="shrink-0 rounded-full bg-muted/70 px-3 py-1.5 text-xs hover:bg-muted"
              onClick={() => {
                onDismiss?.();
                setOpen(true);
              }}
              type="button"
            >
              Pedir mais
            </button>
            <button
              aria-label="Fechar aviso"
              className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-muted"
              onClick={onDismiss}
              type="button"
            >
              <Icon className="size-3.5" name="IconCrossSmall" />
            </button>
          </motion.div>
        ) : null}
        {busy || open || notice ? null : (
          <motion.button
            animate={{ opacity: 1, y: 0 }}
            className="pointer-events-auto flex items-center gap-2 rounded-full border bg-popover py-1.5 pr-4 pl-1.5 text-sm shadow-lg backdrop-blur-xl transition-transform active:scale-95"
            exit={{ opacity: 0, y: 8 }}
            initial={{ opacity: 0, y: 8 }}
            key="pill"
            onClick={() => {
              setPicker(null);
              setOpen(true);
            }}
            type="button"
          >
            <AiMascot className="size-8" />
            Pedir à IA
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Blinking caret drawn after the live text. */
export function LiveCaret() {
  return (
    <motion.span
      animate={{ opacity: [1, 1, 0, 0] }}
      aria-hidden="true"
      className="ml-0.5 inline-block h-[1.1em] w-[3px] translate-y-[3px] rounded-full"
      style={{ backgroundColor: CLAY }}
      transition={{
        duration: 0.9,
        repeat: Number.POSITIVE_INFINITY,
        times: [0, 0.5, 0.5, 1],
      }}
    />
  );
}
