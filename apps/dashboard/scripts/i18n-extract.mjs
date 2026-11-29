// Lists every interface text of the dashboard (JSX text and string literals
// in props, objects and ternaries) into lib/i18n/catalog.json, the texts the
// app translates into other languages. Run after adding screens:
//   node scripts/i18n-extract.mjs

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(
  process.argv[2] ?? path.join(import.meta.dirname, "..")
);
const files = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) {
      if (!["__tests__", "node_modules", "_generated"].includes(f.name))
        walk(p);
    } else if (
      /\.(tsx?|mts)$/.test(f.name) &&
      !/\.test\./.test(f.name) &&
      // the translations themselves (path inside the app, not the checkout)
      !path.relative(root, p).split(path.sep).includes("i18n")
    )
      files.push(p);
  }
};
for (const d of ["app", "components", "lib"]) walk(path.join(root, d));
// Server messages shown to people: new ConvexError("…") in convex/
const serverFiles = [];
for (const f of fs.readdirSync(path.join(root, "convex"))) {
  if (/\.ts$/.test(f) && !/\.test\./.test(f))
    serverFiles.push(path.join(root, "convex", f));
}
const SKIP_PROPS = new Set([
  "className",
  "href",
  "src",
  "key",
  "id",
  "type",
  "name",
  "role",
  "rel",
  "target",
  "method",
  "inputMode",
  "autoComplete",
  "htmlFor",
  "variant",
  "size",
  "side",
  "align",
  "as",
  "mode",
  "accept",
  "pattern",
  "lang",
  "dir",
  "fill",
  "stroke",
  "d",
  "viewBox",
  "xmlns",
  "data-slot",
  "icon",
  "color",
  "kind",
  "format",
  "locale",
  "ref",
]);
const looksText = (s) => {
  const t = s.trim();
  if (t.length < 2 || !/\p{L}/u.test(t)) return false;
  if (/^(https?:|\/|#|\.|@|mailto:|data:|[a-z]+:\/\/)/.test(t)) return false;
  if (
    /^[a-z0-9_\-:./[\]()%#=,&>*!+ ]+$/.test(t) &&
    !/ [a-zà-ú]{3,} [a-zà-ú]/.test(t) &&
    !/[A-ZÀ-Ú]/.test(t)
  ) {
    // lowercase token soup (classes, ids): keep only if it reads like a phrase with accents
    if (!/[à-úç]/.test(t)) return false;
  }
  if (/^[A-Z0-9_]+$/.test(t)) return false; // CONSTANTS
  if (/^[a-z]+[A-Z][A-Za-z]*$/.test(t)) return false; // camelCase
  if (/^Icon[A-Z]/.test(t)) return false;
  if (/^[a-z]+(-[a-z0-9]+)+$/.test(t)) return false; // kebab ids
  if (
    /\b(flex|grid|px-|py-|text-|bg-|rounded|border|size-|gap-|items-|justify-)/.test(
      t
    )
  )
    return false;
  return true;
};
const out = new Map();
/** A string inside `const SOMETHING_WORDS = …` (vocabulary lists). */
const wordList = (n) => {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isVariableDeclaration(p)) return /_WORDS$/.test(p.name.getText());
    if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return false;
  }
  return false;
};
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const sf = ts.createSourceFile(
    f,
    src,
    ts.ScriptTarget.Latest,
    true,
    f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const add = (text) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (looksText(t))
      out.set(t, (out.get(t) ?? new Set()).add(path.relative(root, f)));
  };
  const visit = (n) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    if (ts.isJsxText(n)) add(n.text);
    else if (
      (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) &&
      wordList(n)
    ) {
      // const X_WORDS = [...]: interface words kept even when lowercase
      out.set(n.text, (out.get(n.text) ?? new Set()).add(path.relative(root, f)));
    }
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const p = n.parent;
      if (ts.isJsxAttribute(p) && SKIP_PROPS.has(p.name.getText())) return;
      if (ts.isPropertyAssignment(p) && p.name === n) return; // object keys
      if (
        ts.isPropertyAssignment(p) &&
        [
          "className",
          "href",
          "id",
          "icon",
          "color",
          "key",
          "type",
          "kind",
          "src",
          "swatch",
          "unit",
          "format",
        ].includes(p.name.getText?.() ?? "")
      )
        return;
      if (
        ts.isCallExpression(p) &&
        /^(cn|clsx|require|import|getElementById|querySelector|addEventListener|setAttribute|fetch|localStorage\.\w+|JSON\.\w+|new URL|Intl\.\w+|startsWith|endsWith|includes|split|replace|match|test)$/.test(
          p.expression.getText().split(".").pop() ?? ""
        )
      )
        return;
      if (ts.isLiteralTypeNode(p) || ts.isCaseClause(p)) return;
      if (
        ts.isBinaryExpression(p) &&
        [
          ts.SyntaxKind.EqualsEqualsEqualsToken,
          ts.SyntaxKind.ExclamationEqualsEqualsToken,
        ].includes(p.operatorToken.kind)
      )
        return;
      if (ts.isElementAccessExpression(p)) return;
      add(n.text);
    } else if (ts.isTemplateExpression(n)) {
      // `${n} pedidos` → "{0} pedidos": a template the screen translator
      // matches with the values in place (lib/i18n/templates.ts)
      const p = n.parent;
      const skip =
        (ts.isJsxAttribute(p.parent ?? p) &&
          SKIP_PROPS.has((p.parent ?? p).name?.getText?.() ?? "")) ||
        (ts.isCallExpression(p) &&
          /^(cn|clsx|fetch|querySelector|getElementById|setAttribute|startsWith|endsWith|includes|split|replace|match|test|log|warn|error|info|debug|toBlob|toDataURL|writeText|open|download|setItem|getItem|removeItem)$/.test(
            p.expression.getText().split(".").pop() ?? ""
          )) ||
        ts.isTaggedTemplateExpression(p);
      if (!skip) {
        let key = n.head.text;
        n.templateSpans.forEach((span, i) => {
          key += `{${i}}${span.literal.text}`;
        });
        const statics = key.replace(/\{\d+\}/g, " ");
        // Only texts: letters around the values, no URLs, classes or CSS
        if (
          /\p{L}{2,}/u.test(statics) &&
          looksText(statics) &&
          !/^(https?:|\/|#|\?|&|data:)/.test(key.trim()) &&
          !/[<>{};]|=>|==|\b(px|rem|vh|vw|ms|deg)\b|--/.test(statics) &&
          !/^\{0\}[-_./]/.test(key)
        )
          add(key);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
for (const f of serverFiles) {
  const sf = ts.createSourceFile(
    f,
    fs.readFileSync(f, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const visit = (n) => {
    if (ts.isNewExpression(n) && n.expression.getText() === "ConvexError") {
      const a = n.arguments?.[0];
      if (
        a &&
        (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))
      ) {
        const t = a.text.replace(/\s+/g, " ").trim();
        if (looksText(t))
          out.set(t, (out.get(t) ?? new Set()).add(path.relative(root, f)));
      } else if (a && ts.isTemplateExpression(a)) {
        let key = a.head.text;
        a.templateSpans.forEach((span, i) => {
          key += `{${i}}${span.literal.text}`;
        });
        if (/\p{L}{2,}/u.test(key.replace(/\{\d+\}/g, " ")))
          out.set(key.trim(), new Set([path.relative(root, f)]));
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
const list = [...out.keys()].sort();
fs.writeFileSync(
  process.argv[3] ?? path.join(root, "lib/i18n/catalog.json"),
  JSON.stringify(list, null, 0)
);
console.log(list.length, "textos de", files.length, "arquivos");
