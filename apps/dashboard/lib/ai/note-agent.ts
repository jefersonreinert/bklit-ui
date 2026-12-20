"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { preferredModel } from "@/lib/ai-model-pref";
import {
  type ApplyResult,
  applyPlan,
  pageContext,
  parsePlan,
} from "@/lib/notes/ai-actions";
import type { Note } from "@/lib/notes/types";
import { readEvents, toolLabel, type WriterState } from "./live-writer";

/**
 * The page AI's "do it" step: sends the request and the page's state, gets
 * back operations (icon, cover, databases, views…) and applies them.
 */

const API = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/chat/`;

export interface AgentOutcome extends ApplyResult {
  message: string;
}

export function useNoteAgent() {
  const [state, setState] = useState<WriterState>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const stop = useCallback(() => abort.current?.abort(), []);

  const run = useCallback(
    async (input: {
      note: Note;
      notes: Note[];
      instruction: string;
      mode: "append" | "replace";
      connectors: string[];
      rename: (n: Note, title: string) => void;
    }): Promise<AgentOutcome | null> => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setState({ status: "thinking", tool: null });
      try {
        const context = await pageContext(input.note, input.notes);
        const prompt = [
          `Pedido: ${input.instruction}`,
          `Modo de escrita escolhido na barra: ${input.mode === "replace" ? "reescrever" : "acrescentar"}.`,
          `Estado da página (JSON):\n${context}`,
        ].join("\n\n");
        const res = await fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            model: preferredModel(),
            style: "edit",
            connectors: input.connectors,
            messages: [{ role: "user", content: prompt }],
          }),
        });
        if (!(res.ok && res.body)) {
          setState({
            status: "error",
            message:
              res.status === 503
                ? "A IA não está configurada (salve uma chave em Conectores)."
                : `A IA respondeu com erro ${res.status}.`,
          });
          return null;
        }
        let text = "";
        let notice = "";
        await readEvents(res.body, (e) => {
          if (e.type === "text") {
            text += e.text;
          } else if (e.type === "tool") {
            setState({ status: "thinking", tool: toolLabel(e.server) });
          } else if (e.type === "tool_done") {
            setState({ status: "thinking", tool: null });
          } else if (e.type === "notice" || e.type === "fallback") {
            notice = e.text;
          }
        });
        const plan = parsePlan(text);
        if (!plan) {
          const reply = text.trim() || notice;
          if (!reply) {
            setState({ status: "error", message: "A IA não respondeu." });
            return null;
          }
          setState({ status: "idle" });
          return {
            message: reply,
            done: [],
            errors: [],
            write: null,
            undo: () => undefined,
            content: input.note.content,
          };
        }
        const result = await applyPlan(input.note, plan, {
          rename: input.rename,
          defaultMode: input.mode,
        });
        setState({ status: "idle" });
        return { ...result, message: plan.message ?? "" };
      } catch (err) {
        const aborted =
          err instanceof DOMException && err.name === "AbortError";
        setState(
          aborted
            ? { status: "idle" }
            : { status: "error", message: "Falha de conexão com a IA." }
        );
        return null;
      }
    },
    []
  );

  return { state, run, stop };
}
