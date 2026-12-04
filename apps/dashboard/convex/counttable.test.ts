import { describe, expect, test } from "vitest";
import { colName, csvText, xlsxFiles } from "../lib/export/table-export";
import { buildCountRows, sortCountRows } from "../lib/inventory/count-table";

const item = (id: string, name: string, extra = {}) => ({
  _id: id,
  name,
  category: "wine",
  unit: "ml",
  size: 750,
  container: "garrafa",
  active: true,
  qty: 1500,
  avgCost: 0.02,
  ...extra,
});
const line = (itemId: string, areaId: string, qty: number, full: number) => ({
  itemId,
  areaId,
  full,
  weights: qty % 750 ? [900] : [],
  loose: 0,
  qty,
  estimated: false,
  userName: "Ana",
  updatedAt: 1,
});

describe("count table", () => {
  const items = [
    item("a", "Barolo"),
    item("b", "Albariño"),
    item("c", "Gin", { active: true }),
  ];
  const areas = [
    { _id: "x", name: "Bar" },
    { _id: "y", name: "Adega" },
  ];
  const lines = [
    line("a", "x", 1125, 1),
    line("a", "y", 1500, 2),
    line("b", "y", 750, 1),
  ];

  test("sums areas per item and skips uncounted unless asked", () => {
    const rows = buildCountRows(items, areas, lines, false);
    expect(rows.map((r) => r.name)).toEqual(["Barolo", "Albariño"]);
    const a = rows[0];
    expect(a?.qty).toBe(2625);
    expect(a?.containers).toBe(3.5);
    expect(a?.full).toBe(3);
    expect(a?.open).toBe(1);
    expect(a?.areas).toEqual([
      { area: "Bar", qty: 1125 },
      { area: "Adega", qty: 1500 },
    ]);
    expect(a?.value).toBe(52.5);
    expect(buildCountRows(items, areas, lines, true)).toHaveLength(3);
  });

  test("sorts by quantity and name", () => {
    const rows = buildCountRows(items, areas, lines, false);
    expect(sortCountRows(rows, "qty", true).map((r) => r.name)).toEqual([
      "Barolo",
      "Albariño",
    ]);
    expect(sortCountRows(rows, "name", false).map((r) => r.name)).toEqual([
      "Albariño",
      "Barolo",
    ]);
  });

  test("exports csv and xlsx", () => {
    const t = {
      file: "x",
      title: "Contagem 3 · vinomad",
      headers: ["Item", "Qtd"],
      rows: [
        ['Vinho "A" & <B>', 3.5],
        ["Gin", null],
      ],
      total: ["Total", 3.5],
    };
    expect(csvText(t)).toBe(
      '﻿"Item";"Qtd"\r\n"Vinho ""A"" & <B>";3,5\r\n"Gin";\r\n"Total";3,5'
    );
    const sheet = xlsxFiles(t)["xl/worksheets/sheet1.xml"] ?? "";
    expect(sheet).toContain("Vinho &quot;A&quot; &amp; &lt;B&gt;");
    expect(sheet).toContain('<c r="B2"><v>3.5</v></c>');
    expect(sheet).toContain('<autoFilter ref="A1:B3"/>');
    expect(colName(0)).toBe("A");
    expect(colName(26)).toBe("AA");
  });
});
