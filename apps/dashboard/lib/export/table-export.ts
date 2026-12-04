/**
 * Download any table as CSV, Excel (.xlsx) or PDF, in the browser.
 * The xlsx is a minimal Office Open XML workbook zipped with fflate;
 * the PDF is drawn with jsPDF (A4 landscape, repeats the header on
 * every page).
 */

export type Cell = string | number | null;

export interface ExportTable {
  /** File name without extension. */
  file: string;
  /**
   * Language of the numbers (BCP 47, "pt-BR", "en"): decimal comma or
   * point in the CSV and the PDF. Defaults to Portuguese.
   */
  locale?: string;
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Cell[][];
  /** Footer row (totals), bold. */
  total?: Cell[];
  /** Relative column widths for the PDF (defaults to equal). */
  widths?: number[];
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const QUOTE = /"/g;
const XML_ESC = /[<>&"]/g;
const MINUS = /\u2212/g;
const SQUOTES = /[\u2018\u2019]/g;
const DQUOTES = /[\u201C\u201D]/g;
const ELLIPSIS = /\u2026/g;
const DASHES = /[\u2013\u2014]/g;
const SHEET_BAD = /[\\/?*[\]:]/g;

/** CSV text (semicolon, BOM) that Excel in Europe opens in columns. */
/** "," in pt/es/it…, "." in en/mt: what the spreadsheet app expects. */
export function decimalOf(locale = "pt-BR") {
  return (
    new Intl.NumberFormat(locale)
      .formatToParts(1.5)
      .find((p) => p.type === "decimal")?.value ?? ","
  );
}

export function csvText(t: ExportTable) {
  const dec = decimalOf(t.locale);
  // Excel splits on ";" where the decimal is a comma, on "," elsewhere
  const sep = dec === "," ? ";" : ",";
  const cell = (v: Cell) => {
    if (v === null || v === undefined) {
      return "";
    }
    const s =
      typeof v === "number"
        ? String(v).replace(".", dec)
        : `"${v.replace(QUOTE, '""')}"`;
    return s;
  };
  const all = [t.headers, ...t.rows, ...(t.total ? [t.total] : [])];
  return `﻿${all.map((r) => r.map(cell).join(sep)).join("\r\n")}`;
}

export function downloadCsv(t: ExportTable) {
  save(
    new Blob([csvText(t)], { type: "text/csv;charset=utf-8" }),
    `${t.file}.csv`
  );
}

/** Drops the control characters XML 1.0 does not allow. */
const printable = (s: string) =>
  [...s]
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return c >= 32 || c === 9 || c === 10 || c === 13;
    })
    .join("");

const xml = (s: string) =>
  printable(s).replace(
    XML_ESC,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c] ?? c
  );

/** Column letters: 0 → A, 26 → AA. */
export function colName(i: number): string {
  let n = i + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function sheetRow(cells: Cell[], r: number, style: number) {
  const s = style ? ` s="${style}"` : "";
  const out = cells.map((v, c) => {
    const ref = `${colName(c)}${r}`;
    if (v === null || v === undefined || v === "") {
      return "";
    }
    if (typeof v === "number" && Number.isFinite(v)) {
      return `<c r="${ref}"${s}><v>${v}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
  });
  return `<row r="${r}">${out.join("")}</row>`;
}

/** The xlsx files (path → XML), before zipping. */
export function xlsxFiles(t: ExportTable): Record<string, string> {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const rows = [
    sheetRow(t.headers, 1, 1),
    ...t.rows.map((r, i) => sheetRow(r, i + 2, 0)),
    ...(t.total ? [sheetRow(t.total, t.rows.length + 2, 1)] : []),
  ];
  const widths = t.headers.map((h, c) => {
    const longest = Math.max(
      h.length,
      ...t.rows.slice(0, 500).map((r) => String(r[c] ?? "").length)
    );
    return `<col min="${c + 1}" max="${c + 1}" width="${Math.min(60, longest + 2)}" customWidth="1"/>`;
  });
  const sheetName = xml(t.title.slice(0, 31).replace(SHEET_BAD, " "));
  return {
    "[Content_Types].xml": `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName || "Planilha"}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join("")}</cols><sheetData>${rows.join("")}</sheetData><autoFilter ref="A1:${colName(t.headers.length - 1)}${t.rows.length + 1}"/></worksheet>`,
  };
}

export async function downloadXlsx(t: ExportTable) {
  const { zipSync, strToU8 } = await import("fflate");
  const files = Object.fromEntries(
    Object.entries(xlsxFiles(t)).map(([k, v]) => [k, strToU8(v)])
  );
  const zipped = zipSync(files, { level: 6 });
  save(
    new Blob([zipped as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${t.file}.xlsx`
  );
}

/** jsPDF's built-in fonts are Latin-1: swap the few characters they lack. */
const pdfText = (v: Cell, locale = "pt-PT") =>
  v === null || v === undefined
    ? ""
    : (typeof v === "number" ? v.toLocaleString(locale) : v)
        .replace(MINUS, "-")
        .replace(SQUOTES, "'")
        .replace(DQUOTES, '"')
        .replace(ELLIPSIS, "...")
        .replace(DASHES, "-");

export async function downloadPdf(t: ExportTable) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  // Geist carries the accents of every Latin language (Maltese ħ ġ ż ċ
  // too), Greek and Cyrillic; Helvetica only Western Latin
  const { embedGeist } = await import("@/lib/ops/sheet-pdf");
  const geist = await embedGeist(pdf).catch(() => false);
  const setFont = (bold: boolean) =>
    geist
      ? pdf.setFont(bold ? "Geist-bold" : "Geist-regular", "normal")
      : pdf.setFont("helvetica", bold ? "bold" : "normal");
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const m = 10;
  const total = (t.widths ?? t.headers.map(() => 1)).reduce((a, b) => a + b, 0);
  const cols = (t.widths ?? t.headers.map(() => 1)).map(
    (w) => ((pageW - 2 * m) * w) / total
  );
  const numeric = t.headers.map((_, c) =>
    t.rows.some((r) => typeof r[c] === "number")
  );
  const lineH = 4;
  let y = m;

  const wrap = (s: string, w: number) => {
    const lines = pdf.splitTextToSize(s, w - 2) as string[];
    return lines.slice(0, 3);
  };
  const drawRow = (cells: Cell[], bold: boolean, shade: boolean) => {
    setFont(bold);
    const parts = cells.map((v, c) =>
      wrap(pdfText(v, t.locale), cols[c] ?? 20)
    );
    const h = Math.max(1, ...parts.map((p) => p.length)) * lineH + 2;
    if (y + h > pageH - m) {
      pdf.addPage();
      y = m;
      header();
      setFont(bold);
    }
    if (shade) {
      pdf.setFillColor(242, 242, 242);
      pdf.rect(m, y, pageW - 2 * m, h, "F");
    }
    let x = m;
    parts.forEach((p, c) => {
      const w = cols[c] ?? 20;
      if (numeric[c]) {
        pdf.text(p, x + w - 1, y + lineH, { align: "right" });
      } else {
        pdf.text(p, x + 1, y + lineH);
      }
      x += w;
    });
    y += h;
    pdf.setDrawColor(220, 220, 220);
    pdf.line(m, y, pageW - m, y);
  };
  function header() {
    pdf.setFontSize(8);
    drawRowRaw();
  }
  function drawRowRaw() {
    setFont(true);
    pdf.setFillColor(225, 225, 225);
    pdf.rect(m, y, pageW - 2 * m, lineH + 2, "F");
    let x = m;
    t.headers.forEach((h, c) => {
      const w = cols[c] ?? 20;
      const s = wrap(pdfText(h, t.locale), w)[0] ?? "";
      if (numeric[c]) {
        pdf.text(s, x + w - 1, y + lineH, { align: "right" });
      } else {
        pdf.text(s, x + 1, y + lineH);
      }
      x += w;
    });
    y += lineH + 2;
  }

  setFont(true);
  pdf.setFontSize(14);
  pdf.text(pdfText(t.title, t.locale), m, y + 5);
  y += 8;
  if (t.subtitle) {
    setFont(false);
    pdf.setFontSize(9);
    pdf.text(pdfText(t.subtitle, t.locale), m, y + 3);
    y += 6;
  }
  y += 2;
  header();
  for (const [i, r] of t.rows.entries()) {
    drawRow(r, false, i % 2 === 1);
  }
  if (t.total) {
    drawRow(t.total, true, false);
  }
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    setFont(false);
    pdf.setFontSize(7);
    pdf.text(`${p} / ${pages}`, pageW - m, pageH - 4, { align: "right" });
  }
  pdf.save(`${t.file}.pdf`);
}
