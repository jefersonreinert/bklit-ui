"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/lib/icons";
import {
  newPineScript,
  PINE_BLANK,
  PINE_TEMPLATES,
  type PineError,
  type PineResult,
  type PineScript,
  pineErrorOf,
  pineTitle,
  pineWarnings,
  removePineScript,
  runPine,
  savePineScript,
  setPineOnChart,
  usePineScripts,
} from "@/lib/markets/pine";
import { cn } from "@/lib/utils";
import { HubIcon } from "../hub-icons";
import type { Candle } from "../mt5/engine/ChartEngine";
import { PineCode } from "./pine-code";
import { PineInputsDialog } from "./pine-inputs";

/**
 * Pine Editor (TradingView style): write, compile and save Pine Script®
 * indicators and put them on the chart. Runs on the open chart's candles.
 */

interface Draft {
  id: string | null;
  name: string;
  source: string;
}

type Log =
  | { kind: "ok"; text: string }
  | { kind: "error"; error: PineError }
  | { kind: "info"; text: string }
  | { kind: "warn"; text: string };

const blankDraft = (): Draft => ({ id: null, name: "", source: PINE_BLANK });

export function PineEditor({
  open,
  onClose,
  candles,
  startWith,
}: {
  open: boolean;
  onClose: () => void;
  candles: Candle[];
  /** Script to open (id), or null for a new one */
  startWith: string | null;
}) {
  const scripts = usePineScripts();
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [saved, setSaved] = useState<string>(PINE_BLANK);
  const [log, setLog] = useState<Log[]>([]);
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState(false);
  const [jump, setJump] = useState<{ line: number; n: number } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: on open only
  useEffect(() => {
    if (!open) {
      return;
    }
    const s = startWith ? scripts.find((x) => x.id === startWith) : null;
    load(s ? { id: s.id, name: s.name, source: s.source } : blankDraft());
  }, [open, startWith]);

  if (!open) {
    return null;
  }

  const dirty = draft.source !== saved;
  const current = draft.id ? scripts.find((s) => s.id === draft.id) : null;
  const errorLine =
    log.find((l) => l.kind === "error")?.kind === "error"
      ? (log.find((l) => l.kind === "error") as { error: PineError }).error.line
      : undefined;

  function load(d: Draft) {
    setDraft(d);
    setSaved(d.source);
    setLog([]);
    setList(false);
  }

  const confirmDiscard = () =>
    !dirty || window.confirm("Descartar as alterações não salvas?");

  const compile = async (): Promise<PineResult | null> => {
    if (candles.length === 0) {
      setLog([{ kind: "info", text: "Aguardando as velas do gráfico…" }]);
      return null;
    }
    setBusy(true);
    const t0 = performance.now();
    const warns: Log[] = pineWarnings(draft.source).map((text) => ({
      kind: "warn",
      text,
    }));
    try {
      const result = await runPine(draft.source, candles);
      const ms = Math.round(performance.now() - t0);
      const lines = result.plots.length;
      setLog([
        {
          kind: "ok",
          text: `Compilado: “${result.title}” · ${lines} ${lines === 1 ? "plot" : "plots"} · ${result.overlay ? "no gráfico" : "painel abaixo"} · ${ms} ms`,
        },
        ...warns,
      ]);
      return result;
    } catch (e) {
      setLog([{ kind: "error", error: pineErrorOf(e) }, ...warns]);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const save = (onChart?: boolean): PineScript => {
    const name =
      draft.name.trim() || pineTitle(draft.source) || "Script sem nome";
    const base = current ?? newPineScript(name, draft.source);
    const script: PineScript = {
      ...base,
      name,
      source: draft.source,
      onChart: onChart ?? base.onChart,
    };
    savePineScript(script);
    setDraft({ id: script.id, name, source: draft.source });
    setSaved(draft.source);
    return script;
  };

  const addToChart = async () => {
    const ok = await compile();
    if (!ok) {
      return;
    }
    const script = save(true);
    setPineOnChart(script.id, true);
    onClose();
  };

  return createPortal(
    <div
      aria-label="Pine Editor"
      aria-modal="true"
      className="fixed inset-0 z-[90] flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      role="dialog"
    >
      <header className="flex shrink-0 items-center gap-1 border-b px-2 py-1.5">
        <button
          aria-label="Fechar editor"
          className="flex size-9 items-center justify-center rounded-lg active:bg-muted"
          onClick={() => confirmDiscard() && onClose()}
          type="button"
        >
          <Icon className="size-5" name="IconCrossMedium" />
        </button>
        <input
          aria-label="Nome do script"
          className="min-w-0 flex-1 rounded-md bg-transparent px-2 py-1 font-semibold text-[15px] outline-none focus:bg-muted"
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder={pineTitle(draft.source) ?? "Script sem nome"}
          value={draft.name}
        />
        {dirty ? (
          <span
            className="size-2 shrink-0 rounded-full bg-primary"
            title="Não salvo"
          />
        ) : null}
        <button
          className="rounded-lg px-2.5 py-1.5 text-sm active:bg-muted"
          onClick={() => setList(!list)}
          type="button"
        >
          Abrir
        </button>
        <button
          className="rounded-lg px-2.5 py-1.5 font-medium text-sm active:bg-muted disabled:opacity-40"
          disabled={!dirty && draft.id !== null}
          onClick={() => save()}
          type="button"
        >
          Salvar
        </button>
      </header>

      {list ? (
        <ScriptList
          onNew={() => confirmDiscard() && load(blankDraft())}
          onOpen={(d) => confirmDiscard() && load(d)}
          scripts={scripts}
        />
      ) : (
        <>
          <PineCode
            errorLine={errorLine}
            jumpTo={jump}
            onChange={(source) => setDraft({ ...draft, source })}
            value={draft.source}
          />
          <div className="max-h-32 shrink-0 overflow-y-auto border-t px-3 py-2 font-mono text-[12px]">
            {log.length === 0 ? (
              <p className="text-muted-foreground">
                Pine Script® v5/v6 · toque em Compilar para testar nas{" "}
                {candles.length} velas do gráfico
                <span className="mt-1 block text-[11px]">
                  Motor:{" "}
                  <a
                    className="underline"
                    href="https://github.com/LuxAlgo/PineTS"
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    PineTS
                  </a>{" "}
                  (LuxAlgo, AGPL-3.0) ·{" "}
                  <a
                    className="underline"
                    href="https://github.com/jefersonreinert/bklit-ui"
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    código-fonte
                  </a>
                </span>
              </p>
            ) : (
              log.map((l, i) =>
                l.kind === "error" ? (
                  <button
                    className="block w-full text-left text-destructive"
                    // biome-ignore lint/suspicious/noArrayIndexKey: log lines
                    key={i}
                    onClick={() =>
                      l.error.line &&
                      setJump({ line: l.error.line, n: Date.now() })
                    }
                    type="button"
                  >
                    {l.error.line ? `Linha ${l.error.line}: ` : "Erro: "}
                    {l.error.message}
                  </button>
                ) : (
                  <p
                    className={cn(
                      l.kind === "ok" &&
                        "text-emerald-600 dark:text-emerald-400",
                      l.kind === "warn" && "text-amber-600 dark:text-amber-400",
                      l.kind === "info" && "text-muted-foreground"
                    )}
                    // biome-ignore lint/suspicious/noArrayIndexKey: log lines
                    key={i}
                  >
                    {l.text}
                  </p>
                )
              )
            )}
          </div>
          <footer className="flex shrink-0 items-center gap-2 border-t px-2 py-2">
            {current ? (
              <button
                aria-label="Excluir script"
                className="flex size-9 items-center justify-center rounded-lg text-destructive active:bg-muted"
                onClick={() => {
                  if (window.confirm(`Excluir “${current.name}”?`)) {
                    removePineScript(current.id);
                    load(blankDraft());
                  }
                }}
                type="button"
              >
                <Icon className="size-5" name="IconTrashCan" />
              </button>
            ) : null}
            <button
              className="ml-auto rounded-lg border px-3 py-2 font-medium text-sm active:bg-muted disabled:opacity-50"
              disabled={busy}
              onClick={compile}
              type="button"
            >
              {busy ? "Compilando…" : "Compilar"}
            </button>
            <button
              className="rounded-lg bg-primary px-3 py-2 font-medium text-primary-foreground text-sm active:opacity-80 disabled:opacity-50"
              disabled={busy}
              onClick={addToChart}
              type="button"
            >
              {current?.onChart
                ? "Atualizar no gráfico"
                : "Adicionar ao gráfico"}
            </button>
          </footer>
        </>
      )}
    </div>,
    document.body
  );
}

function ScriptList({
  scripts,
  onOpen,
  onNew,
}: {
  scripts: PineScript[];
  onOpen: (d: Draft) => void;
  onNew: () => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
      <button
        className="mb-4 flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left font-medium text-sm active:bg-muted"
        onClick={onNew}
        type="button"
      >
        <Icon className="size-5" name="IconPlusMedium" />
        Novo script
      </button>
      <h3 className="mb-1.5 px-1 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        Meus scripts
      </h3>
      {scripts.length === 0 ? (
        <p className="mb-4 px-1 text-muted-foreground text-sm">
          Nenhum script salvo ainda.
        </p>
      ) : (
        <div className="mb-4 divide-y rounded-xl border">
          {[...scripts]
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .map((s) => (
              <button
                className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm active:bg-muted"
                key={s.id}
                onClick={() =>
                  onOpen({ id: s.id, name: s.name, source: s.source })
                }
                type="button"
              >
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {s.onChart ? (
                  <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px] text-primary">
                    no gráfico
                  </span>
                ) : null}
              </button>
            ))}
        </div>
      )}
      <h3 className="mb-1.5 px-1 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
        Modelos
      </h3>
      <div className="divide-y rounded-xl border">
        {PINE_TEMPLATES.map((t) => (
          <button
            className="flex w-full items-center px-3 py-2.5 text-left text-sm active:bg-muted"
            key={t.name}
            onClick={() => onOpen({ id: null, name: "", source: t.source })}
            type="button"
          >
            {t.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Indicadores": what's on the chart, the user's scripts and built-ins. */
export function IndicatorsSheet({
  open,
  onClose,
  onEdit,
}: {
  open: boolean;
  onClose: () => void;
  /** Open the Pine Editor on a script (null = new) */
  onEdit: (id: string | null) => void;
}) {
  const scripts = usePineScripts();
  const [tab, setTab] = useState<"mine" | "builtin">("builtin");
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  if (!open) {
    return null;
  }
  const onChart = scripts.filter((s) => s.onChart);
  const addTemplate = (name: string, source: string) => {
    const s = newPineScript(pineTitle(source) ?? name, source);
    savePineScript({ ...s, onChart: true });
  };
  return createPortal(
    <>
      <button
        aria-label="Fechar"
        className="fixed inset-0 z-[80] cursor-default bg-black/30"
        onClick={onClose}
        type="button"
      />
      <div
        aria-label="Indicadores"
        aria-modal="true"
        className="fixed inset-x-0 bottom-0 z-[81] flex max-h-[85dvh] flex-col rounded-t-[24px] border-t bg-background shadow-2xl md:inset-x-auto md:right-4 md:bottom-4 md:w-[420px] md:rounded-2xl md:border"
        role="dialog"
      >
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold text-lg">Indicadores</h2>
          <button
            aria-label="Fechar"
            className="flex size-9 items-center justify-center rounded-full border active:bg-muted"
            onClick={onClose}
            type="button"
          >
            <Icon className="size-4" name="IconCrossMedium" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {onChart.length > 0 ? (
            <>
              <h3 className="mb-1.5 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
                No gráfico
              </h3>
              <div className="mb-4 divide-y rounded-xl border">
                {onChart.map((s) => (
                  <div
                    className="flex items-center gap-1 px-3 py-1.5 text-sm"
                    key={s.id}
                  >
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <button
                      aria-label={`Configurações de ${s.name}`}
                      className="flex size-8 items-center justify-center rounded-lg active:bg-muted"
                      onClick={() => setSettingsFor(s.id)}
                      type="button"
                    >
                      <HubIcon className="size-4" name="settings" />
                    </button>
                    <button
                      aria-label={`Editar ${s.name}`}
                      className="flex size-8 items-center justify-center rounded-lg active:bg-muted"
                      onClick={() => onEdit(s.id)}
                      type="button"
                    >
                      <Icon className="size-4" name="IconPencil" />
                    </button>
                    <button
                      aria-label={`Remover ${s.name} do gráfico`}
                      className="flex size-8 items-center justify-center rounded-lg active:bg-muted"
                      onClick={() => setPineOnChart(s.id, false)}
                      type="button"
                    >
                      <Icon className="size-4" name="IconCrossMedium" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          <div className="mb-3 flex gap-1 rounded-lg bg-muted p-1 text-sm">
            {(
              [
                ["builtin", "Prontos"],
                ["mine", "Meus scripts"],
              ] as const
            ).map(([id, label]) => (
              <button
                className={cn(
                  "flex-1 rounded-md py-1.5",
                  tab === id && "bg-background font-medium shadow-xs"
                )}
                key={id}
                onClick={() => setTab(id)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          {tab === "builtin" ? (
            <div className="divide-y rounded-xl border">
              {PINE_TEMPLATES.map((t) => (
                <button
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm active:bg-muted"
                  key={t.name}
                  onClick={() => addTemplate(t.name, t.source)}
                  type="button"
                >
                  <span className="flex-1">{t.name}</span>
                  <Icon
                    className="size-4 text-muted-foreground"
                    name="IconPlusMedium"
                  />
                </button>
              ))}
            </div>
          ) : (
            <div className="divide-y rounded-xl border">
              {scripts.length === 0 ? (
                <p className="px-3 py-3 text-muted-foreground text-sm">
                  Nenhum script ainda. Crie um no Pine Editor.
                </p>
              ) : (
                scripts.map((s) => (
                  <div
                    className="flex items-center gap-1 px-3 py-1.5 text-sm"
                    key={s.id}
                  >
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <button
                      aria-label={`Configurações de ${s.name}`}
                      className="flex size-8 items-center justify-center rounded-lg active:bg-muted"
                      onClick={() => setSettingsFor(s.id)}
                      type="button"
                    >
                      <HubIcon className="size-4" name="settings" />
                    </button>
                    <button
                      aria-label={`Editar ${s.name}`}
                      className="flex size-8 items-center justify-center rounded-lg active:bg-muted"
                      onClick={() => onEdit(s.id)}
                      type="button"
                    >
                      <Icon className="size-4" name="IconPencil" />
                    </button>
                    <button
                      aria-pressed={s.onChart}
                      className={cn(
                        "rounded-lg px-2 py-1 text-xs",
                        s.onChart
                          ? "bg-primary text-primary-foreground"
                          : "border"
                      )}
                      onClick={() => setPineOnChart(s.id, !s.onChart)}
                      type="button"
                    >
                      {s.onChart ? "No gráfico" : "Adicionar"}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
          <button
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-medium text-sm active:bg-muted"
            onClick={() => onEdit(null)}
            type="button"
          >
            <Icon className="size-4" name="IconCode" />
            Novo script no Pine Editor
          </button>
        </div>
      </div>
      <PineInputsDialog
        onClose={() => setSettingsFor(null)}
        script={scripts.find((s) => s.id === settingsFor) ?? null}
      />
    </>,
    document.body
  );
}
