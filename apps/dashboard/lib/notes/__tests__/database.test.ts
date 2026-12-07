import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  databaseBlock,
  databaseFromCsv,
  databasesToMarkdown,
  groupRows,
  parseDatabase,
  visibleRows,
} from "../database";

const CSV = [
  [
    "Name",
    "Category",
    "Credentials",
    "Description",
    "Status",
    "Created",
    "Site",
    "Done",
    "Tags",
  ],
  [
    "Groq",
    "IA",
    "gsk_abc",
    "Fast LLM",
    "Ativo",
    "December 7, 2026",
    "https://groq.com",
    "Yes",
    "llm, api",
  ],
  [
    "Gmail",
    "Email",
    "pw",
    "Mail",
    "Pausado",
    "January 2, 2026",
    "https://gmail.com",
    "No",
    "mail",
  ],
  [
    "OpenAI",
    "IA",
    "sk-1",
    "GPT",
    "Ativo",
    "March 3, 2025",
    "https://openai.com",
    "No",
    "llm",
  ],
  [
    "Notion",
    "Produtividade",
    "",
    "Docs",
    "Vazio",
    "",
    "https://notion.so",
    "No",
    "docs, api",
  ],
];

const db = databaseFromCsv(CSV, (t) => (t === "Gmail" ? undefined : `id-${t}`));
const type = (name: string) => db.columns.find((c) => c.name === name)?.type;

describe("databaseFromCsv", () => {
  it("infers Notion-like property types", () => {
    assert.equal(type("Name"), "title");
    assert.equal(type("Category"), "select");
    assert.equal(type("Credentials"), "secret");
    assert.equal(type("Description"), "text");
    assert.equal(type("Status"), "status");
    assert.equal(type("Created"), "date");
    assert.equal(type("Site"), "url");
    assert.equal(type("Done"), "checkbox");
    assert.equal(type("Tags"), "multi_select");
  });

  it("links rows to their pages and groups by status", () => {
    assert.equal(db.rows[0]?.page, "id-Groq");
    assert.equal(db.rows[1]?.page, undefined);
    assert.equal(
      db.view.groupBy,
      db.columns.find((c) => c.name === "Status")?.id
    );
    const status = db.columns.find((c) => c.name === "Status");
    assert.equal(
      status?.options?.find((o) => o.name === "Ativo")?.color,
      "green"
    );
  });

  it("round-trips through the fenced block", () => {
    const block = databaseBlock(db);
    const json = block.split("\n").slice(1, -1).join("\n");
    assert.deepEqual(parseDatabase(json), db);
  });
});

describe("views", () => {
  const col = (n: string) => db.columns.find((c) => c.name === n)?.id ?? "";

  it("searches every column except secrets", () => {
    assert.deepEqual(
      visibleRows(db, "gpt").map((r) => r.cells[col("Name")]),
      ["OpenAI"]
    );
    assert.equal(visibleRows(db, "gsk_").length, 0);
  });

  it("filters by select and multi-select values", () => {
    const f = {
      ...db,
      view: {
        ...db.view,
        filters: [{ column: col("Category"), values: ["IA"] }],
      },
    };
    assert.equal(visibleRows(f, "").length, 2);
    const t = {
      ...db,
      view: { ...db.view, filters: [{ column: col("Tags"), values: ["api"] }] },
    };
    assert.deepEqual(
      visibleRows(t, "").map((r) => r.cells[col("Name")]),
      ["Groq", "Notion"]
    );
  });

  it("sorts dates chronologically, empty last", () => {
    const s = {
      ...db,
      view: {
        ...db.view,
        sort: { column: col("Created"), dir: "asc" as const },
      },
    };
    assert.deepEqual(
      visibleRows(s, "").map((r) => r.cells[col("Name")]),
      ["OpenAI", "Gmail", "Groq", "Notion"]
    );
  });

  it("groups rows by an option column", () => {
    const g = groupRows(db, db.rows, col("Status"));
    assert.deepEqual(
      g.map((x) => [x.key, x.rows.length]),
      [
        ["Ativo", 2],
        ["Pausado", 1],
        ["Vazio", 1],
      ]
    );
  });
});

describe("databasesToMarkdown", () => {
  it("exports the block as a table with page links", () => {
    const md = databasesToMarkdown(`# Hub\n\n${databaseBlock(db)}\n\nfim`);
    assert.ok(md.includes("| Name | Category |"));
    assert.ok(md.includes("[Groq](note:id-Groq)"));
    assert.ok(md.endsWith("fim"));
  });
});
