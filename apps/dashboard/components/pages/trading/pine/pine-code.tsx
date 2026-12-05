"use client";

import { type ReactNode, useLayoutEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Code box for Pine Script®: a plain textarea over a coloured copy of the
 * text (keywords, built-ins, strings, numbers, comments) with line numbers.
 */

const KEYWORDS = new Set([
  "if",
  "else",
  "for",
  "to",
  "by",
  "in",
  "while",
  "switch",
  "var",
  "varip",
  "and",
  "or",
  "not",
  "import",
  "export",
  "method",
  "type",
  "enum",
  "return",
  "break",
  "continue",
  "series",
  "simple",
  "const",
  "int",
  "float",
  "bool",
  "string",
  "color",
  "array",
  "matrix",
  "map",
]);
const CONSTANTS = new Set(["true", "false", "na"]);
const SERIES = new Set([
  "open",
  "high",
  "low",
  "close",
  "volume",
  "time",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4",
  "bar_index",
  "last_bar_index",
  "timenow",
]);

const TOKEN =
  /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)|(#[0-9a-fA-F]{6,8}\b)|(\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)(?=\s*\.)|([A-Za-z_][A-Za-z0-9_]*)(?=\s*\()|([A-Za-z_][A-Za-z0-9_]*)|(=>|:=|==|!=|<=|>=|[-+*/%<>=?:])/g;

function highlight(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of code.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) {
      out.push(code.slice(last, at));
    }
    const [text, comment, str, hex, num, ns, fn, word, op] = m;
    let cls = "";
    if (comment) {
      cls = "text-muted-foreground italic";
    } else if (str) {
      cls = "text-emerald-600 dark:text-emerald-400";
    } else if (hex || num) {
      cls = "text-orange-600 dark:text-orange-400";
    } else if (ns) {
      cls = "text-sky-600 dark:text-sky-400";
    } else if (fn) {
      cls = "text-blue-600 dark:text-blue-400";
    } else if (word) {
      if (KEYWORDS.has(word)) {
        cls = "text-fuchsia-600 dark:text-fuchsia-400";
      } else if (CONSTANTS.has(word)) {
        cls = "text-orange-600 dark:text-orange-400";
      } else if (SERIES.has(word)) {
        cls = "text-teal-600 dark:text-teal-400";
      }
    } else if (op) {
      cls = "text-muted-foreground";
    }
    out.push(
      cls ? (
        <span className={cls} key={n++}>
          {text}
        </span>
      ) : (
        text
      )
    );
    last = at + text.length;
  }
  out.push(code.slice(last));
  return out;
}

const BOX =
  "m-0 whitespace-pre p-3 font-mono text-[13px] leading-5 [tab-size:4]";

export function PineCode({
  value,
  onChange,
  errorLine,
  jumpTo,
}: {
  value: string;
  onChange: (v: string) => void;
  /** 1-based line with a compile error */
  errorLine?: number;
  /** Set to a line number to move the caret there */
  jumpTo?: { line: number; n: number } | null;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const pre = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => value.split("\n").length, [value]);
  const colored = useMemo(() => highlight(value), [value]);

  const sync = () => {
    const a = area.current;
    if (!a) {
      return;
    }
    if (pre.current) {
      pre.current.style.transform = `translate(${-a.scrollLeft}px, ${-a.scrollTop}px)`;
    }
    if (gutter.current) {
      gutter.current.style.transform = `translateY(${-a.scrollTop}px)`;
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when asked to jump
  useLayoutEffect(() => {
    const a = area.current;
    if (!(a && jumpTo)) {
      return;
    }
    const rows = value.split("\n");
    let pos = 0;
    for (let i = 0; i < Math.min(jumpTo.line - 1, rows.length); i++) {
      pos += (rows[i]?.length ?? 0) + 1;
    }
    a.focus();
    a.setSelectionRange(pos, pos + (rows[jumpTo.line - 1]?.length ?? 0));
    a.scrollTop = Math.max(0, (jumpTo.line - 4) * 20);
    sync();
  }, [jumpTo]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Tab") {
      return;
    }
    e.preventDefault();
    const a = e.currentTarget;
    const { selectionStart: s, selectionEnd: end } = a;
    const next = `${value.slice(0, s)}    ${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => a.setSelectionRange(s + 4, s + 4));
  };

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-muted/30">
      <div className="relative w-10 shrink-0 overflow-hidden border-r bg-muted/40 text-right">
        <div
          className="py-3 pr-2 font-mono text-[11px] text-muted-foreground leading-5"
          ref={gutter}
        >
          {Array.from({ length: lines }, (_, i) => (
            <div
              className={cn(
                errorLine === i + 1 &&
                  "bg-destructive/20 font-bold text-destructive"
              )}
              // biome-ignore lint/suspicious/noArrayIndexKey: line numbers
              key={i}
            >
              {i + 1}
            </div>
          ))}
        </div>
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <pre
          aria-hidden="true"
          className={cn(
            BOX,
            "pointer-events-none absolute top-0 left-0 min-w-full"
          )}
          ref={pre}
        >
          {colored}
          {"\n"}
        </pre>
        <textarea
          aria-label="Código Pine Script"
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          className={cn(
            BOX,
            "absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent text-transparent caret-foreground outline-none selection:bg-primary/25"
          )}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={sync}
          ref={area}
          spellCheck={false}
          value={value}
          wrap="off"
        />
      </div>
    </div>
  );
}
