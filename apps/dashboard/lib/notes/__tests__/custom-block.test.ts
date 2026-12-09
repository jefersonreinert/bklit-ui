import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildSrcdoc,
  codeHash,
  customBlockText,
  parseCustomBlock,
  parseGenerated,
} from "../custom-block";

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
