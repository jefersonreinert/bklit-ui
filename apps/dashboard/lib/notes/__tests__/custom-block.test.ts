import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSrcdoc,
  codeHash,
  customBlockText,
  parseCustomBlock,
  parseGenerated,
} from "../custom-block";

const SRC_TAG =
  /<script type="application\/json" id="casa-src">([\s\S]*?)<\/script>/;
const MODULE_TAG = /<script type="module">([\s\S]*?)<\/script>/;
const REWRITE = /\.replace\((\/\(from[^\n]*?\/g)/;

const body = (text: string) => text.split("\n").slice(1, -1).join("\n");

test("custom block round-trips through the note text", () => {
  const block = {
    id: "cb_1",
    title: "Org chart",
    access: ["notes" as const],
    state: { done: [1, 2] },
    code: "<div>oi</div>\n<script>\nconst md = `\n```js\nx\n```\n`;\n</script>",
  };
  const text = customBlockText(block);
  assert.ok(text.startsWith("```custom\n"));
  // No line inside may close the fence early
  const inner = body(text).split("\n");
  assert.ok(inner.every((l) => !l.trimStart().startsWith("```")));
  assert.deepEqual(parseCustomBlock(body(text)), block);
});

test("invalid header and unknown access are handled", () => {
  assert.equal(parseCustomBlock("<div>no header</div>"), null);
  const b = parseCustomBlock(
    '{"title":"X","access":["notes","network"]}\n<p/>'
  );
  assert.deepEqual(b?.access, ["notes"]);
  assert.equal(b?.code, "<p/>");
});

test("Claude's answer is parsed (fenced or bare)", () => {
  const g = parseGenerated(
    "TITLE: Painel\nACCESS: databases, notes, internet\n```html\n<div>x</div>\n```"
  );
  assert.deepEqual(g, {
    title: "Painel",
    access: ["databases", "notes"],
    code: "<div>x</div>",
  });
  const bare = parseGenerated("TITLE: A\nACCESS:\n<style>p{}</style><p>a</p>");
  assert.deepEqual(bare.access, []);
  assert.equal(bare.code, "<style>p{}</style><p>a</p>");
});

test("srcdoc puts the CSP and bridge before the block", () => {
  const doc = buildSrcdoc("<p>hi</p>", {
    vars: { background: "#fff" },
    dark: false,
    font: "Inter, $& sans",
  });
  assert.ok(doc.indexOf("Content-Security-Policy") < doc.indexOf("<p>hi</p>"));
  assert.ok(doc.includes("connect-src 'none'"));
  assert.ok(doc.includes("Inter, $& sans"));
  assert.equal(codeHash("a"), codeHash("a"));
  assert.notEqual(codeHash("a"), codeHash("b"));
});

test("React blocks: tsx fence detected and runner rewrites imports", () => {
  const g = parseGenerated(
    'TITLE: Relógio\nACCESS:\n```tsx\nimport { motion } from "motion/react";\nexport default function A() { return <motion.div /> }\n```'
  );
  assert.equal(g.lang, "tsx");
  assert.ok(g.code.startsWith("import { motion }"));
  assert.equal(parseGenerated("```html\n<p/>\n```").lang, undefined);

  const code =
    'import x from "lodash";\nconst s = "</script>";\nexport default () => null;';
  const doc = buildSrcdoc(code, { vars: {}, dark: false, font: "x" }, "tsx");
  assert.ok(doc.includes('<script type="importmap">'));
  // The code can't close its <script> early
  const json = SRC_TAG.exec(doc)?.[1] ?? "";
  assert.equal(JSON.parse(json), code);
  // The runner's import rewrite is a valid regex that finds the specifiers
  const runner = MODULE_TAG.exec(doc)?.[1] ?? "";
  const literal = REWRITE.exec(runner)?.[1] ?? "";
  const re = new Function(`return ${literal}`)() as RegExp;
  const specs = [
    ...'import a from "react";\nimport("./b");\nimport "c";'.matchAll(re),
  ].map((m) => m[3]);
  assert.deepEqual(specs, ["react", "./b", "c"]);
});

test("block lang round-trips", () => {
  const block = {
    id: "cb_2",
    title: "R",
    access: [],
    lang: "tsx" as const,
    code: "export default () => null",
  };
  assert.deepEqual(parseCustomBlock(body(customBlockText(block))), block);
});

test("React is detected without a fence label, and casa resolves", () => {
  const g = parseGenerated(
    'TITLE: X\nACCESS:\n```\nimport { useBlockState } from "casa";\nexport default function X() { return null }\n```'
  );
  assert.equal(g.lang, "tsx");
  const doc = buildSrcdoc(
    "export default () => null",
    { vars: {}, dark: false, font: "x" },
    "tsx"
  );
  assert.ok(doc.includes('if (spec === "casa") return casaUrl;'));
  assert.ok(doc.includes("export function useBlockState"));
});
