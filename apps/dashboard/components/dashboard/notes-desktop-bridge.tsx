"use client";

import { useEffect } from "react";
import {
  addFile,
  createNote,
  currentFiles,
  deleteNote,
  fileBlob,
  loadedNotes,
  saveNote,
} from "@/lib/notes/db";
import { tagsOf } from "@/lib/notes/links";
import type { Note } from "@/lib/notes/types";

/**
 * Desktop app only: lets the terminal (Claude Code, the TUI, the `notas`
 * command) read and write these notes. The desktop app's local bridge sends
 * requests through its preload (window.casabrasaNotesBridge); they run here
 * with the same functions the Notes page uses, so edits sync as usual.
 * In a normal browser the preload doesn't exist and nothing happens.
 */

interface Bridge {
  register: (handler: (op: string, args: Record<string, unknown>) => Promise<unknown>) => void;
}

declare global {
  interface Window {
    casabrasaNotesBridge?: Bridge;
  }
}

const MAX_FILE = 25 * 1024 * 1024;

/** A note as plain JSON for tools (no huge content unless asked). */
const summary = (n: Note) => ({
  id: n.id,
  title: n.title,
  folder: n.folder,
  parentId: n.parentId ?? null,
  pinned: n.pinned,
  tags: tagsOf(n.content),
  attachments: [...n.content.matchAll(/att:([a-z0-9]+)/gi)].map((m) => m[1]),
  chars: n.content.length,
  updatedAt: new Date(n.updatedAt).toISOString(),
});

async function find(ref: unknown) {
  const notes = await loadedNotes();
  const key = String(ref ?? "").trim();
  const lower = key.toLowerCase();
  const note =
    notes.find((n) => n.id === key) ??
    notes.find((n) => n.title.toLowerCase() === lower) ??
    notes.find((n) => n.title.toLowerCase().includes(lower));
  if (!note) {
    throw new Error(`Nota não encontrada: ${key}`);
  }
  return note;
}

const toBase64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
};

const fromBase64 = (b64: string, type: string) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type });
};

async function handle(op: string, a: Record<string, unknown>): Promise<unknown> {
  switch (op) {
    case "list": {
      const notes = await loadedNotes();
      const q = String(a.query ?? "").toLowerCase().trim();
      const tag = String(a.tag ?? "").replace(/^#/, "").toLowerCase();
      const folder = a.folder === undefined ? null : String(a.folder);
      const out = notes
        .filter(
          (n) =>
            (!q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)) &&
            (!tag || tagsOf(n.content).some((t) => t.toLowerCase() === tag)) &&
            (folder === null || n.folder === folder)
        )
        .sort((x, y) => y.updatedAt - x.updatedAt)
        .slice(0, Math.min(Number(a.limit) || 50, 500));
      return { total: notes.length, notes: out.map(summary) };
    }
    case "get": {
      const n = await find(a.ref);
      const files = currentFiles();
      const atts = summary(n).attachments.map((id) => {
        const f = files.find((x) => x.id === id);
        return { id, name: f?.name ?? null, type: f?.type ?? null, size: f?.size ?? null };
      });
      return { ...summary(n), content: n.content, attachments: atts };
    }
    case "create": {
      const parent = a.parent ? await find(a.parent) : null;
      const n = createNote({
        title: String(a.title ?? "Sem título"),
        content: String(a.content ?? ""),
        folder: parent ? "" : String(a.folder ?? ""),
        parentId: parent?.id ?? null,
      });
      return summary(n);
    }
    case "update": {
      const n = await find(a.ref);
      const content =
        typeof a.content === "string"
          ? a.content
          : typeof a.append === "string"
            ? `${n.content}${n.content.endsWith("\n") || !n.content ? "" : "\n\n"}${a.append}`
            : n.content;
      const next = saveNote({
        ...n,
        content,
        title: typeof a.title === "string" ? a.title : n.title,
        folder: typeof a.folder === "string" ? a.folder : n.folder,
        pinned: typeof a.pinned === "boolean" ? a.pinned : n.pinned,
      });
      return summary(next);
    }
    case "delete": {
      const n = await find(a.ref);
      deleteNote(n.id);
      return { deleted: n.id, title: n.title };
    }
    case "file": {
      const id = String(a.id ?? "").replace(/^att:/, "");
      const meta = currentFiles().find((f) => f.id === id);
      const blob = await fileBlob(id);
      if (!(meta && blob)) {
        throw new Error(`Anexo não encontrado: ${id}`);
      }
      if (blob.size > MAX_FILE) {
        throw new Error(`Anexo grande demais (${Math.round(blob.size / 1e6)} MB; máximo 25 MB)`);
      }
      return { id, name: meta.name, type: meta.type, size: blob.size, base64: await toBase64(blob) };
    }
    case "attach": {
      const n = await find(a.ref);
      const name = String(a.name ?? "arquivo");
      const type = String(a.type ?? "application/octet-stream");
      const b64 = String(a.base64 ?? "");
      if (b64.length * 0.75 > MAX_FILE) {
        throw new Error("Arquivo grande demais (máximo 25 MB)");
      }
      const meta = await addFile(new File([fromBase64(b64, type)], name, { type }));
      const embed = type.startsWith("image/") ? `![${name}](att:${meta.id})` : `[${name}](att:${meta.id})`;
      saveNote({ ...n, content: `${n.content}${n.content ? "\n\n" : ""}${embed}` });
      return { id: meta.id, note: n.id, markdown: embed };
    }
    case "transcribe": {
      let b64 = typeof a.base64 === "string" ? a.base64 : "";
      let type = String(a.type ?? "audio/mp4");
      if (!b64 && a.id) {
        const f = (await handle("file", { id: a.id })) as { base64: string; type: string };
        b64 = f.base64;
        type = f.type;
      }
      const res = await fetch("/api/voice/transcribe/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio: b64, mimeType: type }),
      });
      const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) {
        throw new Error(
          body.error === "audio_too_long"
            ? "Áudio longo demais para transcrever (até ~2 MB)."
            : (body.error ?? `Transcrição falhou (${res.status})`)
        );
      }
      return { text: body.text ?? "" };
    }
    case "ping":
      return { ok: true, notes: (await loadedNotes()).length };
    default:
      throw new Error(`Operação desconhecida: ${op}`);
  }
}

export function NotesDesktopBridge() {
  useEffect(() => {
    window.casabrasaNotesBridge?.register(handle);
  }, []);
  return null;
}
