"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toApiImage } from "@/components/pages/ai/attachments";
import { type ChatModelId, DEFAULT_MODEL } from "@/lib/ai-models";
import {
  type BlockAccess,
  type BlockLang,
  parseGenerated,
} from "@/lib/notes/custom-block";
import { databasesForPrompt } from "@/lib/notes/custom-data";
import { currentNotes } from "@/lib/notes/db";
import { readEvents } from "./live-writer";

/** Asks Claude for a custom block's code (new, or a change to the current). */

const API = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/chat/`;

export interface GeneratedBlock {
  title: string;
  access: BlockAccess[];
  /** "tsx" = React component; HTML otherwise. */
  lang?: BlockLang;
  code: string;
}

export type BlockWriterState =
  | { status: "idle" }
  | { status: "writing"; chars: number; preview: string }
  | { status: "done"; block: GeneratedBlock }
  | { status: "error"; message: string };

function buildPrompt(input: {
  request: string;
  current?: GeneratedBlock;
  noteTitle: string;
  context?: string;
}) {
  const dbs = databasesForPrompt();
  const titles = currentNotes()
    .slice(0, 60)
    .map((n) => n.title)
    .filter(Boolean)
    .join(" · ");
  return [
    `Nota onde o bloco fica: "${input.noteTitle || "Sem título"}"`,
    input.context ?? null,
    dbs ? `Bases de dados existentes nas notas:\n${dbs}` : null,
    titles ? `Algumas notas existentes: ${titles}` : null,
    input.current
      ? `Bloco atual "${input.current.title}" (ACCESS: ${input.current.access.join(", ") || "nenhum"}):\n\`\`\`${input.current.lang === "tsx" ? "tsx" : "html"}\n${input.current.code}\n\`\`\`\n\nAltere o bloco conforme o pedido e devolva o código completo.`
      : "Crie um bloco novo.",
    `Pedido: ${input.request}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function useBlockWriter() {
  const [state, setState] = useState<BlockWriterState>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const stop = useCallback(() => {
    abort.current?.abort();
    setState({ status: "idle" });
  }, []);
  const reset = useCallback(() => setState({ status: "idle" }), []);

  const start = useCallback(
    async (input: {
      request: string;
      current?: GeneratedBlock;
      noteTitle: string;
      context?: string;
      /** Reference pictures (screenshots, sketches) as data URLs. */
      images?: string[];
      /** Connectors switched on in the composer (Notion, Drive…). */
      connectors?: string[];
      model?: ChatModelId;
    }) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setState({ status: "writing", chars: 0, preview: "" });
      let text = "";
      let notice = "";
      try {
        const res = await fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            // Blocks are code: the strongest model unless another is chosen
            model: input.model ?? DEFAULT_MODEL,
            style: "block",
            connectors: input.connectors ?? [],
            messages: [
              {
                role: "user",
                content: buildPrompt(input),
                ...(input.images?.length
                  ? { images: input.images.map(toApiImage) }
                  : {}),
              },
            ],
          }),
        });
        if (!(res.ok && res.body)) {
          setState({
            status: "error",
            message:
              res.status === 503
                ? "A IA não está configurada no servidor (ANTHROPIC_API_KEY)."
                : `A IA respondeu com erro ${res.status}.`,
          });
          return;
        }
        await readEvents(res.body, (e) => {
          if (e.type === "text") {
            text += e.text;
            setState({
              status: "writing",
              chars: text.length,
              preview: text.slice(-600),
            });
          } else if (e.type === "notice" || e.type === "fallback") {
            notice = e.text;
          }
        });
        const block = parseGenerated(text);
        if (!block.code) {
          setState({
            status: "error",
            message: notice || "O Claude não devolveu código. Tente de novo.",
          });
          return;
        }
        setState({
          status: "done",
          block: {
            ...block,
            title: block.title || input.current?.title || "Bloco",
          },
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setState({ status: "error", message: "Falha de conexão com a IA." });
      }
    },
    []
  );

  return { state, start, stop, reset };
}
