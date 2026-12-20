/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Box, Text, useApp, useInput, useStdout } from "ink";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type AgentEvent, MODELS, type ModelId, runTurn } from "./agent.ts";
import { calendarPanel, HELP, markdown, marketsPanel, newsPanel, pad, wrap } from "./render.ts";
import {
  type Conversation,
  type Entry,
  loadConversations,
  newConversation,
  saveConversations,
  titleFrom,
} from "./store.ts";
import { C, ink } from "./theme.ts";
import { TOOL_LABELS } from "./tools.ts";

const COMMANDS = [
  { name: "/mercados", hint: "painel de cotações" },
  { name: "/calendario", hint: "eventos econômicos (hoje, amanha, semana)" },
  { name: "/noticias", hint: "manchetes do mercado" },
  { name: "/modelo", hint: "opus · sonnet · haiku" },
  { name: "/nova", hint: "conversa nova" },
  { name: "/conversas", hint: "mostrar/esconder a lista" },
  { name: "/apagar", hint: "apaga a conversa aberta" },
  { name: "/limpar", hint: "limpa a tela" },
  { name: "/ajuda", hint: "comandos e teclas" },
  { name: "/sair", hint: "fechar" },
];

const EXAMPLES = [
  "Como estão os principais índices hoje?",
  "Quais eventos de alto impacto saem hoje?",
  "Resuma as notícias do mercado em 5 pontos",
  "Compare ouro, petróleo e bitcoin no dia",
];

const SPIN = ["◐", "◓", "◑", "◒"];

const modelLabel = (id: ModelId) => MODELS.find((m) => m.id === id)?.label ?? id;

function toolArgs(input: unknown): string {
  if (!input || typeof input !== "object") {
    return "";
  }
  const parts = Object.values(input as Record<string, unknown>)
    .filter((v) => v !== undefined && v !== "")
    .map((v) => (Array.isArray(v) ? v.join(", ") : String(v)));
  const s = parts.join(" · ");
  return s.length > 60 ? `${s.slice(0, 58)}…` : s;
}

/** Transcript entries -> wrapped, coloured lines. */
function linesFor(entries: Entry[], width: number, frame: number): string[] {
  const out: string[] = [];
  for (const e of entries) {
    if (out.length) {
      out.push("");
    }
    if (e.kind === "user") {
      for (const l of wrap(ink.fg(e.text), width - 2)) {
        out.push(`${ink.accent("▍")} ${l}`);
      }
    } else if (e.kind === "assistant") {
      out.push(`${ink.accent("◆")} ${ink.muted("Assistente")}`);
      const body = markdown(e.text) + (e.streaming ? ink.accent(" ▋") : "");
      for (const l of wrap(body, width - 2)) {
        out.push(`  ${l}`);
      }
    } else if (e.kind === "tool") {
      const icon =
        e.state === "running" ? ink.accent(SPIN[frame % 4] ?? "◐") : e.state === "done" ? ink.up("✓") : ink.down("✗");
      const short = e.name.replace(/^mcp__\w+?__/, "");
      out.push(`  ${icon} ${ink.text(TOOL_LABELS[short] ?? short)}  ${ink.faint(toolArgs(e.input))}`);
    } else if (e.kind === "panel") {
      for (const l of wrap(e.text, width)) {
        out.push(l);
      }
    } else {
      const paint = e.tone === "error" ? ink.down : ink.muted;
      for (const l of wrap(paint(e.text), width - 2)) {
        out.push(`  ${l}`);
      }
    }
  }
  return out;
}

function Welcome({ width }: { width: number }) {
  const logo = ["   ▄▄▄▄▄   ", " ▄█▀   ▀█▄ ", " █   ◆   █ ", " ▀█▄   ▄█▀ ", "   ▀▀▀▀▀   "];
  return (
    <Box alignItems="center" flexDirection="column" flexGrow={1} justifyContent="center">
      {logo.map((l) => (
        <Text color={C.accent} key={l}>
          {l}
        </Text>
      ))}
      <Box marginTop={1}>
        <Text bold color={C.fg}>
          Casa Brasa
        </Text>
        <Text color={C.muted}> · assistente no terminal</Text>
      </Box>
      <Box flexDirection="column" marginTop={2} width={Math.min(width, 64)}>
        <Text color={C.muted}>Experimente perguntar:</Text>
        {EXAMPLES.map((ex) => (
          <Text color={C.text} key={ex}>
            {"  "}
            <Text color={C.faint}>›</Text> {ex}
          </Text>
        ))}
        <Box marginTop={1}>
          <Text color={C.muted}>
            ou digite <Text color={C.accent}>/</Text> para ver os comandos ·{" "}
            <Text color={C.accent}>/mercados</Text> abre o painel
          </Text>
        </Box>
      </Box>
    </Box>
  );
}

export function App() {
  const { exit } = useApp();
  const { stdout: out } = useStdout();
  const stdout = out as NodeJS.WriteStream;
  const [size, setSize] = useState({ cols: stdout.columns || 100, rows: stdout.rows || 30 });
  useEffect(() => {
    const onResize = () => setSize({ cols: stdout.columns || 100, rows: stdout.rows || 30 });
    stdout.on("resize", onResize);
    return () => {
      stdout.off("resize", onResize);
    };
  }, [stdout]);

  const [convs, setConvs] = useState<Conversation[]>(() => {
    const saved = loadConversations();
    return saved.length ? saved : [newConversation("opus")];
  });
  const [activeId, setActiveId] = useState(() => convs[0]?.id ?? "");
  const active = convs.find((c) => c.id === activeId) ?? convs[0];
  const [input, setInput] = useState("");
  const [cursor, setCursor] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [suggIdx, setSuggIdx] = useState(0);
  const [scroll, setScroll] = useState(0);
  const [sidebar, setSidebar] = useState(true);
  const [busy, setBusy] = useState<string | null>(null); // conversation id streaming
  const [frame, setFrame] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => saveConversations(convs), [convs]);
  useEffect(() => {
    if (!busy) {
      return;
    }
    const t = setInterval(() => setFrame((f) => f + 1), 120);
    return () => clearInterval(t);
  }, [busy]);

  const update = useCallback((id: string, fn: (c: Conversation) => Conversation) => {
    setConvs((prev) =>
      prev
        .map((c) => (c.id === id ? fn(c) : c))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    );
  }, []);

  const push = useCallback(
    (id: string, ...entries: Entry[]) =>
      update(id, (c) => ({ ...c, updatedAt: Date.now(), entries: [...c.entries, ...entries] })),
    [update],
  );

  const panel = useCallback(
    async (id: string, label: string, make: () => Promise<string>) => {
      push(id, { kind: "note", text: `${label}…` });
      try {
        const text = await make();
        update(id, (c) => ({ ...c, entries: [...c.entries.slice(0, -1), { kind: "panel", text }] }));
      } catch (err) {
        update(id, (c) => ({
          ...c,
          entries: [
            ...c.entries.slice(0, -1),
            { kind: "note", tone: "error", text: `Não foi possível carregar: ${err instanceof Error ? err.message : err}` },
          ],
        }));
      }
      setScroll(0);
    },
    [push, update],
  );

  const startNew = useCallback(() => {
    const c = newConversation(active?.model ?? "opus");
    setConvs((prev) => [c, ...prev.filter((x) => x.entries.length > 0)]);
    setActiveId(c.id);
    setScroll(0);
  }, [active?.model]);

  const ask = useCallback(
    (text: string) => {
      if (!active || busy) {
        return;
      }
      const id = active.id;
      const first = active.entries.every((e) => e.kind !== "user");
      update(id, (c) => ({
        ...c,
        title: first ? titleFrom(text) : c.title,
        updatedAt: Date.now(),
        entries: [...c.entries, { kind: "user", text, at: Date.now() }],
      }));
      setBusy(id);
      setScroll(0);
      const abort = new AbortController();
      abortRef.current = abort;

      const onEvent = (e: AgentEvent) => {
        update(id, (c) => {
          const entries = [...c.entries];
          const last = entries.at(-1);
          const endStream = () => {
            if (last?.kind === "assistant" && last.streaming) {
              entries[entries.length - 1] = { ...last, streaming: false };
            }
          };
          if (e.type === "session") {
            return { ...c, sessionId: e.sessionId };
          }
          if (e.type === "text") {
            if (last?.kind === "assistant" && last.streaming) {
              entries[entries.length - 1] = { ...last, text: last.text + e.text };
            } else {
              entries.push({ kind: "assistant", text: e.text, at: Date.now(), streaming: true });
            }
            return { ...c, entries };
          }
          if (e.type === "tool_start") {
            endStream();
            entries.push({ kind: "tool", id: e.id, name: e.name, state: "running" });
            return { ...c, entries };
          }
          if (e.type === "tool_input" || e.type === "tool_done") {
            return {
              ...c,
              entries: entries.map((x) =>
                x.kind === "tool" && x.id === e.id
                  ? e.type === "tool_input"
                    ? { ...x, input: e.input }
                    : { ...x, state: e.error ? "error" : "done" }
                  : x,
              ),
            };
          }
          // done
          endStream();
          if (e.error) {
            entries.push({ kind: "note", tone: "error", text: e.error });
          }
          return {
            ...c,
            entries,
            updatedAt: Date.now(),
            sessionId: e.sessionId ?? c.sessionId,
            costUsd: c.costUsd + (e.costUsd ?? 0),
          };
        });
        if (e.type === "done") {
          setBusy(null);
          abortRef.current = null;
        }
      };

      void runTurn(text, { model: active.model, resume: active.sessionId, abort, onEvent });
    },
    [active, busy, update],
  );

  const command = useCallback(
    (raw: string) => {
      if (!active) {
        return;
      }
      const [cmd = "", ...rest] = raw.trim().split(/\s+/);
      const arg = rest.join(" ").trim();
      const id = active.id;
      switch (cmd.toLowerCase()) {
        case "/mercados":
          void panel(id, "Carregando mercados", () =>
            marketsPanel(arg ? arg.split(/[\s,]+/).map((s) => s.toUpperCase()) : []),
          );
          break;
        case "/calendario":
        case "/calendário": {
          const which = (["hoje", "amanha", "semana"].includes(arg.replace("ã", "a")) ? arg.replace("ã", "a") : "hoje") as
            | "hoje"
            | "amanha"
            | "semana";
          void panel(id, "Carregando calendário", () => calendarPanel(which));
          break;
        }
        case "/noticias":
        case "/notícias":
          void panel(id, "Carregando notícias", () => newsPanel(arg || undefined));
          break;
        case "/modelo": {
          const wanted = MODELS.find((m) => m.id === arg.toLowerCase());
          const next =
            wanted?.id ?? MODELS[(MODELS.findIndex((m) => m.id === active.model) + 1) % MODELS.length]?.id ?? "opus";
          update(id, (c) => ({ ...c, model: next }));
          push(id, { kind: "note", text: `Modelo: ${modelLabel(next)}` });
          break;
        }
        case "/nova":
          startNew();
          break;
        case "/conversas":
          setSidebar((s) => !s);
          break;
        case "/apagar": {
          const rest2 = convs.filter((c) => c.id !== id);
          const next = rest2[0] ?? newConversation(active.model);
          setConvs(rest2.length ? rest2 : [next]);
          setActiveId(next.id);
          break;
        }
        case "/limpar":
          update(id, (c) => ({ ...c, entries: [] }));
          break;
        case "/ajuda":
        case "/help":
          push(id, { kind: "panel", text: HELP });
          setScroll(0);
          break;
        case "/sair":
        case "/exit":
          abortRef.current?.abort();
          exit();
          break;
        default:
          push(id, { kind: "note", tone: "error", text: `Comando desconhecido: ${cmd}. Digite /ajuda.` });
      }
    },
    [active, convs, exit, panel, push, startNew, update],
  );

  // ---------- layout

  const { cols, rows } = size;
  const sideW = sidebar && cols >= 96 ? 30 : 0;
  const boxW = cols - sideW;
  const innerW = Math.max(20, boxW - 2 - 4);
  const showSugg = input.startsWith("/") && !input.includes(" ");
  const sugg = showSugg ? COMMANDS.filter((c) => c.name.startsWith(input.toLowerCase())).slice(0, 6) : [];
  const bodyH = Math.max(6, rows - 1 - 3 - 1 - sugg.length);
  const viewH = bodyH - 2;

  const lines = useMemo(() => linesFor(active?.entries ?? [], innerW, frame), [active?.entries, innerW, frame]);
  const maxScroll = Math.max(0, lines.length - viewH);
  const off = Math.min(scroll, maxScroll);
  const visible = lines.slice(Math.max(0, lines.length - viewH - off), lines.length - off);

  // ---------- keys

  useInput((ch, key) => {
    if (key.ctrl && ch === "c") {
      abortRef.current?.abort();
      exit();
      return;
    }
    if (key.escape) {
      if (busy) {
        abortRef.current?.abort();
      } else {
        setInput("");
        setCursor(0);
      }
      return;
    }
    if (key.pageUp) {
      setScroll((s) => Math.min(maxScroll, s + Math.max(3, viewH - 2)));
      return;
    }
    if (key.pageDown) {
      setScroll((s) => Math.max(0, s - Math.max(3, viewH - 2)));
      return;
    }
    if (key.ctrl && ch === "n") {
      startNew();
      return;
    }
    if (key.ctrl && ch === "b") {
      setSidebar((s) => !s);
      return;
    }
    if (key.ctrl && (ch === "o" || ch === "p")) {
      const i = convs.findIndex((c) => c.id === active?.id);
      const next = convs[i + (ch === "p" ? 1 : -1)];
      if (next) {
        setActiveId(next.id);
        setScroll(0);
      }
      return;
    }
    if (key.ctrl && ch === "u") {
      setInput(input.slice(cursor));
      setCursor(0);
      return;
    }
    if (key.ctrl && ch === "w") {
      const before = input.slice(0, cursor).replace(/\S+\s*$/, "");
      setInput(before + input.slice(cursor));
      setCursor(before.length);
      return;
    }
    if (key.tab && sugg.length) {
      const pick = sugg[Math.min(suggIdx, sugg.length - 1)];
      if (pick) {
        setInput(`${pick.name} `);
        setCursor(pick.name.length + 1);
      }
      return;
    }
    if (key.upArrow || key.downArrow) {
      if (sugg.length) {
        setSuggIdx((i) => (i + (key.upArrow ? -1 : 1) + sugg.length) % sugg.length);
        return;
      }
      if (!history.length) {
        return;
      }
      const idx = key.upArrow ? Math.min(history.length - 1, histIdx + 1) : Math.max(-1, histIdx - 1);
      setHistIdx(idx);
      const v = idx < 0 ? "" : (history[idx] ?? "");
      setInput(v);
      setCursor(v.length);
      return;
    }
    if (key.leftArrow) {
      setCursor((c) => Math.max(0, c - 1));
      return;
    }
    if (key.rightArrow) {
      setCursor((c) => Math.min(input.length, c + 1));
      return;
    }
    if (key.return) {
      let text = input.trim();
      if (sugg.length && showSugg) {
        const pick = sugg[Math.min(suggIdx, sugg.length - 1)];
        if (pick) {
          text = pick.name;
        }
      }
      if (!text) {
        return;
      }
      setHistory((h) => [text, ...h.filter((x) => x !== text)].slice(0, 50));
      setHistIdx(-1);
      setInput("");
      setCursor(0);
      setSuggIdx(0);
      if (text.startsWith("/")) {
        command(text);
      } else {
        ask(text);
      }
      return;
    }
    if (key.backspace || key.delete) {
      if (cursor > 0) {
        setInput(input.slice(0, cursor - 1) + input.slice(cursor));
        setCursor(cursor - 1);
      }
      return;
    }
    if (key.ctrl || key.meta || !ch) {
      return;
    }
    // typed or pasted text (new lines become spaces)
    const clean = ch.replace(/\r?\n|\r/g, " ").replace(/[\x00-\x1f\x7f]/g, "");
    if (!clean) {
      return;
    }
    setInput(input.slice(0, cursor) + clean + input.slice(cursor));
    setCursor(cursor + clean.length);
    setSuggIdx(0);
  });

  // ---------- view

  const status = busy
    ? `${ink.accent(SPIN[frame % 4] ?? "◐")} ${ink.text("pensando")} ${ink.faint("· Esc para parar")}`
    : `${ink.up("●")} ${ink.muted("pronto")}`;
  const cost = active?.costUsd ? ink.faint(`≈ US$ ${active.costUsd.toFixed(4)}`) : "";
  const before = input.slice(0, cursor);
  const at = input[cursor] ?? " ";
  const after = input.slice(cursor + 1);
  const room = Math.max(10, cols - 8);
  const shownBefore = before.length > room ? `…${before.slice(-(room - 1))}` : before;

  return (
    <Box flexDirection="column" height={rows} width={cols}>
      {/* header */}
      <Box justifyContent="space-between" width={cols}>
        <Text>
          <Text backgroundColor={C.accent} bold color="#1a1815">
            {" ◆ CASA BRASA "}
          </Text>
          <Text color={C.muted}>  assistente</Text>
        </Text>
        <Text>
          <Text color={C.faint}>{active?.title ?? ""}</Text>
          <Text color={C.line}>{"  │  "}</Text>
          <Text color={C.accent}>{modelLabel(active?.model ?? "opus")}</Text>
          <Text color={C.faint}> via Claude Code </Text>
        </Text>
      </Box>

      {/* body */}
      <Box height={bodyH}>
        {sideW ? (
          <Box borderColor={C.line} borderStyle="round" flexDirection="column" height={bodyH} paddingX={1} width={sideW}>
            <Text>
              <Text bold color={C.fg}>
                Conversas
              </Text>
              <Text color={C.faint}> {convs.filter((c) => c.entries.length).length}</Text>
            </Text>
            <Text color={C.faint}>{"─".repeat(sideW - 4)}</Text>
            {convs.slice(0, Math.max(1, Math.floor((bodyH - 6) / 2))).map((c) => {
              const on = c.id === active?.id;
              const when = new Date(c.updatedAt).toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
              return (
                <Box flexDirection="column" key={c.id}>
                  <Text color={on ? C.fg : C.text} bold={on} wrap="truncate">
                    {on ? ink.accent("▍") : " "}
                    {c.title}
                  </Text>
                  <Text color={C.faint} wrap="truncate">
                    {"  "}
                    {when} · {modelLabel(c.model)}
                    {busy === c.id ? ` · ${SPIN[frame % 4]}` : ""}
                  </Text>
                </Box>
              );
            })}
            <Box flexGrow={1} />
            <Text color={C.faint} wrap="truncate">Ctrl+N nova · Ctrl+O/P</Text>
          </Box>
        ) : null}
        <Box
          borderColor={C.line}
          borderStyle="round"
          flexDirection="column"
          height={bodyH}
          paddingX={2}
          width={boxW}
        >
          {active?.entries.length ? (
            <Box flexDirection="column" height={viewH} overflow="hidden">
              {visible.map((l, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional
                <Text key={i} wrap="truncate">
                  {l || " "}
                </Text>
              ))}
            </Box>
          ) : (
            <Welcome width={innerW} />
          )}
          {off > 0 ? <Text color={C.faint}>{pad("", innerW - 22)}↓ {off} linhas abaixo · PgDn</Text> : null}
        </Box>
      </Box>

      {/* command suggestions */}
      {sugg.map((s, i) => (
        <Text key={s.name}>
          {"  "}
          <Text backgroundColor={i === suggIdx ? C.line : undefined} color={i === suggIdx ? C.fg : C.accent}>
            {` ${pad(s.name, 13)}`}
          </Text>
          <Text color={C.muted}>{`  ${s.hint}`}</Text>
        </Text>
      ))}

      {/* input */}
      <Box borderColor={busy ? C.faint : C.accentDim} borderStyle="round" paddingX={1} width={cols}>
        <Text color={C.accent}>❯ </Text>
        {input ? (
          <Text color={C.fg}>
            {shownBefore}
            <Text inverse>{at}</Text>
            {after}
          </Text>
        ) : (
          <Text color={C.faint}>
            <Text inverse> </Text>
            {busy ? " aguarde a resposta… (Esc para parar)" : " pergunte algo ou digite / para comandos"}
          </Text>
        )}
      </Box>

      {/* footer */}
      <Box justifyContent="space-between" width={cols}>
        <Text>
          {" "}
          {status}
        </Text>
        <Text color={C.faint}>
          /ajuda · PgUp/PgDn rolar · Ctrl+B lista · Ctrl+C sair {cost ? " " : ""}
          {cost}
        </Text>
      </Box>
    </Box>
  );
}
