import fs from "node:fs";
import path from "node:path";
import { HOME, type ModelId } from "./agent.ts";

/** What the transcript shows. Panels are pre-rendered (coloured) text. */
export type Entry =
  | { kind: "user"; text: string; at: number }
  | { kind: "assistant"; text: string; at: number; streaming?: boolean }
  | { kind: "tool"; id: string; name: string; input?: unknown; state: "running" | "done" | "error" }
  | { kind: "panel"; text: string }
  | { kind: "note"; text: string; tone?: "error" | "info" };

export interface Conversation {
  id: string;
  title: string;
  model: ModelId;
  /** Agent SDK session to resume */
  sessionId?: string;
  updatedAt: number;
  costUsd: number;
  entries: Entry[];
}

const FILE = path.join(HOME, "conversas.json");

export function loadConversations(): Conversation[] {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return Array.isArray(data) ? (data as Conversation[]) : [];
  } catch {
    return [];
  }
}

let timer: NodeJS.Timeout | null = null;

export function saveConversations(list: Conversation[]) {
  if (timer) {
    clearTimeout(timer);
  }
  timer = setTimeout(() => {
    try {
      // keep the last 100 conversations; streaming flags never persist
      const clean = list.slice(0, 100).map((c) => ({
        ...c,
        entries: c.entries.map((e) =>
          e.kind === "assistant" ? { ...e, streaming: false } : e.kind === "tool" && e.state === "running" ? { ...e, state: "error" as const } : e,
        ),
      }));
      fs.writeFileSync(FILE, JSON.stringify(clean));
    } catch {
      // disk full / read-only: the session still works
    }
  }, 250);
}

export const newConversation = (model: ModelId): Conversation => ({
  id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  title: "Nova conversa",
  model,
  updatedAt: Date.now(),
  costUsd: 0,
  entries: [],
});

/** First words of the first question. */
export const titleFrom = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 42 ? `${t.slice(0, 40).trimEnd()}…` : t || "Nova conversa";
};
