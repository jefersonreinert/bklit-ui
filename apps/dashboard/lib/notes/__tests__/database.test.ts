import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activeView,
  chartData,
  type Database,
  type DbView,
  databaseBlock,
  databaseFromCsv,
  databasesToMarkdown,
  groupRows,
  numberValue,
  parseDatabase,
  rowSpan,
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
const type = (d: Database, name: string) =>
  d.columns.find((c) => c.name === name)?.type;
const col = (d: Database, n: string) =>
  d.columns.find((c) => c.name === n)?.id ?? "";
const withView = (d: Database, patch: Partial<DbView>): Database => ({
  ...d,
  views: d.views.map((v) =>
    v.id === activeView(d).id ? { ...v, ...patch } : v
  ),
});

describe("databaseFromCsv", () => {
  it("infers Notion-like property types", () => {
    assert.equal(type(db, "Name"), "title");
    assert.equal(type(db, "Category"), "select");
    assert.equal(type(db, "Credentials"), "secret");
    assert.equal(type(db, "Description"), "text");
    assert.equal(type(db, "Status"), "status");
    assert.equal(type(db, "Created"), "date");
    assert.equal(type(db, "Site"), "url");
    assert.equal(type(db, "Done"), "checkbox");
    assert.equal(type(db, "Tags"), "multi_select");
  });

  it("links rows to their pages", () => {
    assert.equal(db.rows[0]?.page, "id-Groq");
    assert.equal(db.rows[1]?.page, undefined);
    const status = db.columns.find((c) => c.name === "Status");
    assert.equal(
      status?.options?.find((o) => o.name === "Ativo")?.color,
      "green"
    );
  });

  it("starts with the views its properties allow", () => {
    assert.deepEqual(
      db.views.map((v) => v.type),
      ["table", "board", "calendar", "chart"]
    );
    const board = db.views.find((v) => v.type === "board");
    assert.equal(board?.groupBy, col(db, "Status"));
    const cal = db.views.find((v) => v.type === "calendar");
    assert.equal(cal?.dateColumn, col(db, "Created"));
    assert.equal(db.active, "v1");
  });

  it("round-trips through the fenced block", () => {
    const block = databaseBlock(db);
    const json = block.split("\n").slice(1, -1).join("\n");
    assert.deepEqual(parseDatabase(json), db);
  });
});

describe("Notion exports", () => {
  const trades = databaseFromCsv(
    [
      [
        "Symbol",
        "Account",
        "Net Profit",
        "Risk (%)",
        "Open Time",
        "Close Time",
        "Outcome",
        "Place",
        "Image",
      ],
      [
        "GBPUSD",
        "Back-Testing (https://app.notion.com/p/Back-Testing-1a9)",
        "$12.09",
        "0.26%",
        "September 21, 2024 23:34 (GMT+2)",
        "September 23, 2024 0:04 (GMT+2)",
        "Win",
        "London, UK",
        "Trades/GBPUSD%201/chart.png",
      ],
      [
        "EURUSD",
        "Prop-Valuation (https://app.notion.com/p/Prop-9f1), Back-Testing (https://app.notion.com/p/Back-Testing-1a9)",
        "-$14.00",
        "1.10%",
        "October 1, 2024",
        "October 3, 2024",
        "Loss",
        "",
        "",
      ],
      [
        "GBPUSD",
        "",
        "$1,000.50",
        "0.50%",
        "October 9, 2024",
        "October 9, 2024",
        "Win",
        "",
        "",
      ],
    ],
    {
      rowPage: (_t, _r, i) => `p${i}`,
      viewHeader: ["Symbol", "Account", "Net Profit"],
      file: (p) => (p.endsWith("chart.png") ? "att:img1" : null),
    }
  );

  it("reads relations, money, percent, places and images", () => {
    assert.equal(type(trades, "Account"), "relation");
    assert.equal(
      trades.rows[1]?.cells[col(trades, "Account")],
      "Prop-Valuation, Back-Testing"
    );
    assert.equal(type(trades, "Net Profit"), "number");
    assert.equal(
      trades.columns.find((c) => c.name === "Net Profit")?.format,
      "dollar"
    );
    assert.equal(
      trades.columns.find((c) => c.name === "Risk (%)")?.format,
      "percent"
    );
    assert.equal(type(trades, "Open Time"), "date");
    assert.equal(type(trades, "Place"), "place");
    assert.equal(type(trades, "Image"), "files");
    assert.equal(trades.rows[0]?.cells[col(trades, "Image")], "att:img1");
  });

  it("suggests timeline, gallery, chart and map; hides what the view hid", () => {
    assert.deepEqual(
      trades.views.map((v) => v.type),
      ["table", "board", "calendar", "timeline", "gallery", "chart", "map"]
    );
    const tl = trades.views.find((v) => v.type === "timeline");
    assert.equal(tl?.dateColumn, col(trades, "Open Time"));
    assert.equal(tl?.endColumn, col(trades, "Close Time"));
    const chart = trades.views.find((v) => v.type === "chart")?.chart;
    assert.equal(chart?.x, col(trades, "Outcome"));
    assert.equal(chart?.y, col(trades, "Net Profit"));
    assert.equal(chart?.agg, "sum");
    const table = trades.views[0];
    assert.ok(table?.hidden?.includes(col(trades, "Outcome")));
    assert.ok(!table?.hidden?.includes(col(trades, "Net Profit")));
  });

  it("sums money for the chart and spans dates", () => {
    const chart = trades.views.find((v) => v.type === "chart")?.chart;
    assert.ok(chart);
    assert.deepEqual(chartData(trades, trades.rows, chart), [
      { label: "Win", value: 1012.59 },
      { label: "Loss", value: -14 },
    ]);
    const first = trades.rows[0];
    assert.ok(first);
    const span = rowSpan(
      first,
      col(trades, "Open Time"),
      col(trades, "Close Time")
    );
    assert.equal(span?.days, 2);
  });
});

describe("views", () => {
  it("searches every column except secrets", () => {
    assert.deepEqual(
      visibleRows(db, "gpt").map((r) => r.cells[col(db, "Name")]),
      ["OpenAI"]
    );
    assert.equal(visibleRows(db, "gsk_").length, 0);
  });

  it("filters by select and multi-select values", () => {
    const f = withView(db, {
      filters: [{ column: col(db, "Category"), values: ["IA"] }],
    });
    assert.equal(visibleRows(f, "").length, 2);
    const t = withView(db, {
      filters: [{ column: col(db, "Tags"), values: ["api"] }],
    });
    assert.deepEqual(
      visibleRows(t, "").map((r) => r.cells[col(db, "Name")]),
      ["Groq", "Notion"]
    );
  });

  it("sorts dates chronologically, empty last", () => {
    const s = withView(db, {
      sort: { column: col(db, "Created"), dir: "asc" },
    });
    assert.deepEqual(
      visibleRows(s, "").map((r) => r.cells[col(db, "Name")]),
      ["OpenAI", "Gmail", "Groq", "Notion"]
    );
  });

  it("groups rows by an option column", () => {
    const g = groupRows(db, db.rows, col(db, "Status"));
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

describe("values", () => {
  it("parses money in both conventions", () => {
    assert.equal(numberValue("$1,000,000.00"), 1_000_000);
    assert.equal(numberValue("-$14.00"), -14);
    assert.equal(numberValue("1.234,5"), 1234.5);
    assert.equal(numberValue("0.26%"), 0.26);
  });

  it("opens databases saved with one view (v1)", () => {
    const v1 = JSON.stringify({
      v: 1,
      columns: [
        { id: "a", name: "Name", type: "title" },
        { id: "b", name: "X", type: "text", hidden: true },
      ],
      rows: [],
      view: { type: "board", groupBy: null },
    });
    const parsed = parseDatabase(v1);
    assert.equal(parsed?.views[0]?.type, "board");
    assert.deepEqual(parsed?.views[0]?.hidden, ["b"]);
    assert.equal(parsed?.columns[1]?.hidden, undefined);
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

describe("geographic databases", () => {
  const communes = databaseFromCsv(
    [
      [
        "Name",
        "Department Code",
        "INSEE Code",
        "Latitude",
        "Longitude",
        "Population",
        "Region Name",
      ],
      ["Ajaccio", "2A", "2A004", "41.93", "8.74", "71361", "Corse"],
      [
        "Lyon",
        "69",
        "69123",
        "45.76",
        "4.83",
        "522250",
        "Auvergne-Rhône-Alpes",
      ],
      [
        "Annecy",
        "74",
        "74010",
        "45.9",
        "6.12",
        "130721",
        "Auvergne-Rhône-Alpes",
      ],
      ["Paris", "75", "75056", "48.86", "2.35", "2133111", "Île-de-France"],
    ],
    () => undefined
  );

  it("keeps codes as text and maps by latitude/longitude", () => {
    assert.equal(type(communes, "Department Code"), "text");
    assert.equal(type(communes, "INSEE Code"), "text");
    const map = communes.views.find((v) => v.type === "map");
    assert.equal(map?.latColumn, col(communes, "Latitude"));
    assert.equal(map?.lngColumn, col(communes, "Longitude"));
  });

  it("charts a quantity, not the coordinates", () => {
    const chart = communes.views.find((v) => v.type === "chart")?.chart;
    assert.equal(chart?.y, col(communes, "Population"));
    assert.equal(chart?.x, col(communes, "Region Name"));
  });
});
