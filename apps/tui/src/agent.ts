import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { casaBrasaServer, SERVER_NAME, TOOL_NAMES } from "./tools.ts";

/**
 * One turn of the conversation through the Claude Agent SDK. It runs on
 * this computer's Claude Code sign-in (no API key). Built-in tools are off:
 * the assistant only has the read-only Casa Brasa tools.
 */

export const MODELS = [
  { id: "opus", label: "Opus" },
  { id: "sonnet", label: "Sonnet" },
  { id: "haiku", label: "Haiku" },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];

/** Sessions live in their own folder, apart from your projects. */
export const HOME = path.join(os.homedir(), ".casabrasa");
fs.mkdirSync(HOME, { recursive: true });

const SYSTEM = `Você é o Assistente da Casa Brasa, dentro de um terminal (TUI).
A Casa Brasa é um restaurante; o dono também acompanha mercados (forex, índices, ouro, cripto, ações) e o calendário econômico.

Responda sempre em português do Brasil, direto e bem organizado:
- Use Markdown simples: títulos curtos, listas e tabelas pequenas (no máximo 6 colunas, o terminal é estreito).
- Para preços, variações, eventos econômicos ou notícias, use SEMPRE as ferramentas; nunca invente números.
- Diga a hora dos eventos no horário de Portugal/Malta quando fizer sentido (as ferramentas dão UTC).
- Números no formato brasileiro (1.234,56) e variações com sinal (+0,42%).
- Não dê recomendação personalizada de investimento; pode explicar contexto, riscos e o que os dados mostram.
- Seja breve por padrão; aprofunde quando pedirem.

Notas: você lê e escreve as notas do app (ferramentas notas_*). Leia antes de editar e, ao mudar um trecho, envie o conteúdo completo sem perder anexos att:<id>.
Para imagens use notas_abrir_anexo (você vê a imagem); para áudio, notas_transcrever_audio. Só apague notas quando pedirem claramente.`

export type AgentEvent =
  | { type: "session"; sessionId: string }
  | { type: "text"; text: string }
  | { type: "tool_start"; id: string; name: string }
  | { type: "tool_input"; id: string; input: unknown }
  | { type: "tool_done"; id: string; error: boolean }
  | { type: "done"; costUsd?: number; sessionId?: string; error?: string };

export async function runTurn(
  prompt: string,
  opts: { model: ModelId; resume?: string; abort: AbortController; onEvent: (e: AgentEvent) => void },
) {
  const { onEvent } = opts;
  const toolIds = new Map<number, string>(); // content block index -> tool id
  try {
    const q = query({
      prompt,
      options: {
        model: opts.model,
        cwd: HOME,
        resume: opts.resume,
        systemPrompt: SYSTEM,
        tools: [],
        mcpServers: { [SERVER_NAME]: casaBrasaServer },
        allowedTools: TOOL_NAMES,
        settingSources: [],
        includePartialMessages: true,
        abortController: opts.abort,
      },
    });
    for await (const m of q) {
      if (m.type === "system" && m.subtype === "init") {
        onEvent({ type: "session", sessionId: m.session_id });
      } else if (m.type === "stream_event") {
        const ev = m.event;
        if (ev.type === "content_block_start" && ev.content_block.type === "tool_use") {
          toolIds.set(ev.index, ev.content_block.id);
          onEvent({ type: "tool_start", id: ev.content_block.id, name: ev.content_block.name });
        } else if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
          onEvent({ type: "text", text: ev.delta.text });
        }
      } else if (m.type === "assistant") {
        for (const block of m.message.content) {
          if (block.type === "tool_use") {
            onEvent({ type: "tool_input", id: block.id, input: block.input });
          }
        }
      } else if (m.type === "user") {
        const content = m.message.content;
        if (Array.isArray(content)) {
          for (const block of content) {
            if (typeof block === "object" && block && "type" in block && block.type === "tool_result") {
              onEvent({ type: "tool_done", id: block.tool_use_id, error: block.is_error === true });
            }
          }
        }
      } else if (m.type === "result") {
        onEvent({
          type: "done",
          costUsd: m.total_cost_usd,
          sessionId: m.session_id,
          error: m.subtype === "success" ? undefined : `A resposta terminou com erro (${m.subtype}).`,
        });
        return;
      }
    }
    onEvent({ type: "done" });
  } catch (err) {
    if (opts.abort.signal.aborted) {
      onEvent({ type: "done", error: "Resposta interrompida." });
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    onEvent({
      type: "done",
      error: /login|auth|credential|401/i.test(msg)
        ? `Não consegui usar o login do Claude Code. Abra um terminal e rode: claude  (depois /login). Detalhe: ${msg}`
        : msg,
    });
  }
}
