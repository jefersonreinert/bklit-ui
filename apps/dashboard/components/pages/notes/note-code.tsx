"use client";

import { useEffect, useId, useState } from "react";
import { Icon } from "@/lib/icons";
import { type CodeLanguage, codeLanguage } from "@/lib/notes/code-lang";
import { cn } from "@/lib/utils";

/**
 * Notion-style code blocks for notes: a header with the language and a
 * copy button, code coloured by Shiki (every language Notion offers) with
 * the app's theme colours (see .note-code in globals.css), and Mermaid
 * diagrams drawn like Notion does (Prévia / Código / Dividido).
 */

type Highlighter = Awaited<
  ReturnType<typeof import("shiki")["createHighlighter"]>
>;

interface Shiki {
  highlighter: Highlighter;
  known: (id: string) => boolean;
}

let shikiPromise: Promise<Shiki> | null = null;

/** One highlighter for the page; grammars load when first needed. */
function loadShiki() {
  shikiPromise ??= (async () => {
    const [
      { createHighlighter, bundledLanguages },
      { createCssVariablesTheme },
    ] = await Promise.all([import("shiki"), import("shiki/core")]);
    const theme = createCssVariablesTheme({
      name: "note-css-variables",
      variablePrefix: "--shiki-",
      fontStyle: true,
    });
    const highlighter = await createHighlighter({ themes: [theme], langs: [] });
    return {
      highlighter,
      known: (id: string) => id in bundledLanguages,
    };
  })();
  return shikiPromise;
}

interface Token {
  content: string;
  color?: string;
  fontStyle?: number;
}

const ITALIC = 1;
const BOLD = 2;
/** Shiki font styles are bit flags (1 italic, 2 bold, 4 underline). */
const hasStyle = (v: number | undefined, flag: number) =>
  Math.floor((v ?? 0) / flag) % 2 === 1;

/** Lines of coloured tokens (null until the grammar is ready). */
function useTokens(code: string, raw: string) {
  const [state, setState] = useState<{
    lines: Token[][] | null;
    lang: CodeLanguage;
  }>({ lines: null, lang: codeLanguage(raw) });
  useEffect(() => {
    let alive = true;
    (async () => {
      const { highlighter, known } = await loadShiki();
      const lang = codeLanguage(raw, known);
      if (
        lang.id !== "text" &&
        !highlighter.getLoadedLanguages().includes(lang.id)
      ) {
        await highlighter.loadLanguage(lang.id as never);
      }
      const { tokens } = highlighter.codeToTokens(code, {
        lang: lang.id as never,
        theme: "note-css-variables",
      });
      if (alive) {
        setState({ lines: tokens, lang });
      }
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [code, raw]);
  return state;
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground text-xs opacity-70 transition hover:bg-muted hover:opacity-100"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      type="button"
    >
      <Icon
        className="size-3.5"
        name={done ? "IconCheckmark1Small" : "IconSquareBehindSquare1"}
      />
      {done ? "Copiado" : "Copiar"}
    </button>
  );
}

function CodeLines({ code, raw }: { code: string; raw: string }) {
  const { lines } = useTokens(code, raw);
  return (
    <pre className="note-code overflow-x-auto whitespace-pre-wrap break-words px-4 pt-1 pb-4 font-mono text-[13px] leading-relaxed">
      <code>
        {lines
          ? lines.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines have no id
              <span className="block min-h-[1lh]" key={i}>
                {line.map((t, j) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: tokens have no id
                    key={j}
                    style={{
                      color: t.color,
                      fontStyle: hasStyle(t.fontStyle, ITALIC)
                        ? "italic"
                        : undefined,
                      fontWeight: hasStyle(t.fontStyle, BOLD) ? 600 : undefined,
                    }}
                  >
                    {t.content}
                  </span>
                ))}
              </span>
            ))
          : code}
      </code>
    </pre>
  );
}

function Frame({
  label,
  code,
  children,
  tools,
}: {
  label: string;
  code: string;
  children: React.ReactNode;
  tools?: React.ReactNode;
}) {
  return (
    <div className="group/code my-3 overflow-hidden rounded-xl border bg-muted/50">
      <div className="flex items-center justify-between gap-2 px-3 pt-2 pb-1">
        <span className="text-muted-foreground text-xs">{label}</span>
        <div className="flex items-center gap-1">
          {tools}
          <CopyButton text={code} />
        </div>
      </div>
      {children}
    </div>
  );
}

export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const label = codeLanguage(lang).label;
  return (
    <Frame code={code} label={label}>
      <CodeLines code={code} raw={lang} />
    </Frame>
  );
}

/* ---------------------------------------------------------------- Mermaid */

/** Theme class on <html> (light / beige / dark), to redraw diagrams. */
export function useThemeKey() {
  const [key, setKey] = useState("");
  useEffect(() => {
    const el = document.documentElement;
    const read = () => setKey(el.className);
    read();
    const obs = new MutationObserver(read);
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return key;
}

/** A CSS colour (oklch, var…) as #rrggbb, which Mermaid can read. */
export function hex(cssVar: string, fallback: string) {
  const probe = document.createElement("span");
  probe.style.color = `var(${cssVar}, ${fallback})`;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) {
    return fallback;
  }
  ctx.fillStyle = computed;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function mermaidTheme() {
  const bg = hex("--background", "#ffffff");
  const card = hex("--card", "#ffffff");
  const muted = hex("--muted", "#f4f4f5");
  const fg = hex("--foreground", "#111111");
  const sub = hex("--muted-foreground", "#666666");
  const border = hex("--border", "#e4e4e7");
  const charts = [1, 2, 3, 4, 5].map((n) => hex(`--chart-${n}`, sub));
  return {
    background: bg,
    mainBkg: card,
    primaryColor: card,
    primaryTextColor: fg,
    primaryBorderColor: sub,
    secondaryColor: muted,
    secondaryTextColor: fg,
    secondaryBorderColor: border,
    tertiaryColor: bg,
    tertiaryTextColor: fg,
    tertiaryBorderColor: border,
    textColor: fg,
    lineColor: sub,
    nodeBorder: sub,
    clusterBkg: muted,
    clusterBorder: border,
    edgeLabelBackground: bg,
    noteBkgColor: muted,
    noteTextColor: fg,
    noteBorderColor: border,
    actorBkg: card,
    actorBorder: sub,
    actorTextColor: fg,
    signalColor: fg,
    signalTextColor: fg,
    labelBoxBkgColor: muted,
    labelTextColor: fg,
    sectionBkgColor: muted,
    altSectionBkgColor: bg,
    taskBkgColor: charts[2],
    taskBorderColor: charts[1],
    activeTaskBkgColor: charts[1],
    doneTaskBkgColor: charts[3],
    critBkgColor: hex("--destructive", "#bf4d43"),
    gridColor: border,
    pieStrokeColor: bg,
    pieOuterStrokeColor: border,
    pieTitleTextColor: fg,
    pieSectionTextColor: bg,
    pieLegendTextColor: fg,
    ...Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [`pie${i + 1}`, charts[i % 5]])
    ),
    fontFamily: getComputedStyle(document.body).fontFamily,
    fontSize: "14px",
  };
}

type View = "preview" | "code" | "split";
const VIEWS: { key: View; label: string }[] = [
  { key: "code", label: "Código" },
  { key: "preview", label: "Prévia" },
  { key: "split", label: "Dividido" },
];

let mermaidQueue: Promise<unknown> = Promise.resolve();

function useMermaid(code: string, themeKey: string) {
  const base = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [out, setOut] = useState<{ svg?: string; error?: string }>({});
  // biome-ignore lint/correctness/useExhaustiveDependencies: redraw in the new theme colours
  useEffect(() => {
    let alive = true;
    // Mermaid keeps global settings: draw one diagram at a time
    mermaidQueue = mermaidQueue.then(async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          themeVariables: mermaidTheme(),
        });
        // Check first: a failed render leaves Mermaid's big "Syntax error"
        // picture at the end of the page
        await mermaid.parse(code);
        const id = `mmd${base}${Date.now()}`;
        try {
          const { svg } = await mermaid.render(id, code);
          if (alive) {
            setOut({ svg });
          }
        } finally {
          for (const leftover of [id, `d${id}`]) {
            document.getElementById(leftover)?.remove();
          }
        }
      } catch (error) {
        if (alive) {
          setOut({
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    });
    return () => {
      alive = false;
    };
  }, [code, themeKey, base]);
  return out;
}

const MAX_WIDTH = /max-width:\s*([\d.]+)px;?/;

/**
 * Mermaid shrinks a diagram to the block's width (unreadable when it is
 * big); draw it at its own size instead and let the block scroll sideways.
 */
function naturalSize(svg: string) {
  const width = MAX_WIDTH.exec(svg)?.[1];
  return width
    ? svg.replace(MAX_WIDTH, "").replace('width="100%"', `width="${width}"`)
    : svg;
}

function MermaidPreview({ svg, error }: { svg?: string; error?: string }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) {
      return;
    }
    const close = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [full]);
  if (error) {
    return (
      <p className="px-4 pb-4 text-muted-foreground text-xs">
        Não é um diagrama Mermaid válido, então mostro o texto.{" "}
        <span className="opacity-70">({error.split("\n")[0]})</span>
      </p>
    );
  }
  if (!svg) {
    return (
      <p className="py-6 text-center text-muted-foreground text-xs">
        Desenhando…
      </p>
    );
  }
  return (
    <>
      <button
        aria-label="Ver o diagrama em tela cheia"
        className="block w-full cursor-zoom-in px-4 pb-4 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
        onClick={() => setFull(true)}
        type="button"
      >
        <span
          className="block"
          // Mermaid output, sanitized by Mermaid (securityLevel "strict")
          // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized SVG
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </button>
      {full ? (
        <div className="fixed inset-0 z-[100] flex flex-col bg-background">
          <div className="flex items-center justify-between border-b px-4 py-2">
            <span className="text-muted-foreground text-sm">Mermaid</span>
            <button
              className="rounded-md px-2 py-1 text-sm hover:bg-muted"
              onClick={() => setFull(false)}
              type="button"
            >
              Fechar
            </button>
          </div>
          <div
            className="min-h-0 flex-1 overflow-auto p-6 [&_svg]:mx-auto"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitized SVG
            dangerouslySetInnerHTML={{ __html: naturalSize(svg) }}
          />
        </div>
      ) : null}
    </>
  );
}

export function MermaidBlock({ code }: { code: string }) {
  const [view, setView] = useState<View>("preview");
  const themeKey = useThemeKey();
  const { svg, error } = useMermaid(code, themeKey);
  const preview = <MermaidPreview error={error} svg={svg} />;
  return (
    <Frame
      code={code}
      label="Mermaid"
      tools={
        <div className="flex rounded-md bg-background/60 p-0.5">
          {VIEWS.map((v) => (
            <button
              className={cn(
                "rounded px-1.5 py-0.5 text-xs transition",
                view === v.key
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
              key={v.key}
              onClick={() => setView(v.key)}
              type="button"
            >
              {v.label}
            </button>
          ))}
        </div>
      }
    >
      {view === "code" ? <CodeLines code={code} raw="mermaid" /> : null}
      {view === "preview" && error ? (
        <CodeLines code={code} raw="text" />
      ) : null}
      {view === "preview" ? preview : null}
      {view === "split" ? (
        <div className="grid gap-2 md:grid-cols-2">
          <CodeLines code={code} raw="mermaid" />
          {preview}
        </div>
      ) : null}
    </Frame>
  );
}
