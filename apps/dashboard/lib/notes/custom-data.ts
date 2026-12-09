"use client";

import {
  DATABASE_LANG,
  type Database,
  parseDatabase,
  titleColumn,
} from "./database";
import { currentNotes, fileBlob } from "./db";
import type { Note } from "./types";

/**
 * What a custom block can read through window.casa: notes and the
 * databases inside them, with cells keyed by column name (easy to use
 * from code Claude writes).
 */

const DB_FENCE = `\`\`\`${DATABASE_LANG}`;
const ATT = /^att:/;

export function noteSummary(n: Note) {
  return {
    id: n.id,
    title: n.title,
    folder: n.folder,
    icon: n.icon?.startsWith("att:") ? undefined : n.icon,
    parentId: n.parentId ?? null,
    updatedAt: n.updatedAt,
  };
}

export function findNote(idOrTitle: unknown): Note | undefined {
  if (typeof idOrTitle !== "string") {
    return undefined;
  }
  const notes = currentNotes();
  const lower = idOrTitle.trim().toLowerCase();
  return (
    notes.find((n) => n.id === idOrTitle) ??
    notes.find((n) => n.title.trim().toLowerCase() === lower)
  );
}

interface FoundDatabase {
  id: string;
  name: string;
  note: Note;
  db: Database;
}

const HEADING_MARKS = /^#+\s*/;

/** A heading just above the block names it, like in Notion. */
function nameAbove(lines: string[], at: number, fallback: string) {
  for (let j = at - 1; j >= 0 && at - j < 4; j--) {
    const t = lines[j]?.trim() ?? "";
    if (t.startsWith("#")) {
      return t.replace(HEADING_MARKS, "");
    }
    if (t) {
      break;
    }
  }
  return fallback;
}

/** Every ```database block in every note (id = noteId:index). */
function allDatabases(): FoundDatabase[] {
  const out: FoundDatabase[] = [];
  for (const note of currentNotes()) {
    if (!note.content.includes(DB_FENCE)) {
      continue;
    }
    const lines = note.content.split("\n");
    let index = 0;
    lines.forEach((l, i) => {
      if (l.trim() !== DB_FENCE) {
        return;
      }
      const db = parseDatabase(lines[i + 1] ?? "");
      if (db) {
        out.push({
          id: `${note.id}:${index}`,
          name: nameAbove(lines, i, note.title),
          note,
          db,
        });
      }
      index++;
    });
  }
  return out;
}

export function listDatabases() {
  return allDatabases().map((f) => ({
    id: f.id,
    name: f.name,
    noteId: f.note.id,
    noteTitle: f.note.title,
    columns: f.db.columns.map((c) => ({ name: c.name, type: c.type })),
    rowCount: f.db.rowCount ?? f.db.rows.length,
  }));
}

export async function getDatabase(idOrName: unknown) {
  if (typeof idOrName !== "string") {
    throw new Error("Informe o id ou o nome da base.");
  }
  const all = allDatabases();
  const lower = idOrName.trim().toLowerCase();
  const found =
    all.find((f) => f.id === idOrName) ??
    all.find((f) => f.name.toLowerCase() === lower) ??
    all.find((f) => f.note.title.toLowerCase() === lower);
  if (!found) {
    throw new Error(`Base não encontrada: ${idOrName}`);
  }
  let rows = found.db.rows;
  if (found.db.rowsRef) {
    const blob = await fileBlob(found.db.rowsRef.replace(ATT, ""));
    rows = blob ? (JSON.parse(await blob.text()) as Database["rows"]) : [];
  }
  const title = titleColumn(found.db);
  const names = new Map(found.db.columns.map((c) => [c.id, c.name]));
  return {
    id: found.id,
    name: found.name,
    noteId: found.note.id,
    columns: found.db.columns.map((c) => ({
      name: c.name,
      type: c.type,
      options: c.options?.map((o) => o.name),
    })),
    titleColumn: title?.name ?? null,
    rows: rows.map((r) => ({
      id: r.id,
      pageId: r.page ?? null,
      title: title ? (r.cells[title.id] ?? "") : "",
      cells: Object.fromEntries(
        Object.entries(r.cells).map(([k, v]) => [names.get(k) ?? k, v])
      ),
    })),
  };
}

/** Short schema of the databases, so Claude writes code against them. */
export function databasesForPrompt(max = 15) {
  return listDatabases()
    .slice(0, max)
    .map(
      (d) =>
        `- "${d.name}" (id ${d.id}, ${d.rowCount} linhas): ${d.columns
          .map((c) => `${c.name} [${c.type}]`)
          .join(", ")}`
    )
    .join("\n");
}
