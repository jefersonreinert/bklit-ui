"use client";


import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { SelectField } from "@/components/ui/select-field";
import { Icon } from "@/lib/icons";
import {
  type PineInput,
  type PineScript,
  pineInputs,
  setPineInputs,
} from "@/lib/markets/pine";
import { cn } from "@/lib/utils";

/**
 * The script's inputs (input.int, input.float, input.bool, input.string,
 * input.source, input.color...) as a form, like TradingView's indicator
 * settings. Only values different from the code's defaults are kept.
 */

const keyOf = (i: PineInput) => i.title ?? i.name;

const SOURCE_LABEL: Record<string, string> = {
  open: "Abertura",
  high: "Máxima",
  low: "Mínima",
  close: "Fechamento",
  hl2: "(H+L)/2",
  hlc3: "(H+L+C)/3",
  ohlc4: "(O+H+L+C)/4",
  hlcc4: "(H+L+C+C)/4",
};

const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;

/** "#RRGGBB" for <input type=color>, keeping the alpha to put back */
function splitColor(v: unknown): { rgb: string; alpha: string } {
  const s = typeof v === "string" ? v : "#2962FF";
  const m = s.match(HEX);
  return m
    ? { rgb: `#${m[1]}`, alpha: m[2] ?? "" }
    : { rgb: "#2962ff", alpha: "" };
}

function Field({
  input,
  value,
  onChange,
}: {
  input: PineInput;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const box =
    "h-9 w-full rounded-lg border bg-background px-2.5 text-sm outline-none focus:ring-2 focus:ring-ring/40";
  const options = input.options?.map(String);
  if (input.type === "bool") {
    return (
      <button
        aria-checked={value === true}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors",
          value === true ? "bg-primary" : "bg-muted-foreground/30"
        )}
        onClick={() => onChange(value !== true)}
        role="switch"
        type="button"
      >
        <span
          className={cn(
            "absolute top-0.5 size-5 rounded-full bg-background shadow transition-transform",
            value === true ? "translate-x-[22px]" : "translate-x-0.5"
          )}
        />
      </button>
    );
  }
  if (options && options.length > 0) {
    return (
      <SelectField
        className={box}
        onChange={(e) => onChange(e.target.value)}
        value={String(value)}
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {input.type === "source" ? (SOURCE_LABEL[o] ?? o) : o}
          </option>
        ))}
      </SelectField>
    );
  }
  if (input.type === "color") {
    const { rgb, alpha } = splitColor(value);
    return (
      <input
        aria-label={keyOf(input)}
        className="h-9 w-16 cursor-pointer rounded-lg border bg-background p-1"
        onChange={(e) => onChange(`${e.target.value.toUpperCase()}${alpha}`)}
        type="color"
        value={rgb}
      />
    );
  }
  if (
    input.type === "int" ||
    input.type === "float" ||
    input.type === "price"
  ) {
    return (
      <input
        className={cn(box, "tabular-nums")}
        inputMode={input.type === "int" ? "numeric" : "decimal"}
        max={input.maxval}
        min={input.minval}
        onChange={(e) => {
          const n = Number(e.target.value.replace(",", "."));
          onChange(
            e.target.value === "" || Number.isNaN(n) ? e.target.value : n
          );
        }}
        step={input.step ?? (input.type === "int" ? 1 : "any")}
        type="number"
        value={value === undefined || value === null ? "" : String(value)}
      />
    );
  }
  return (
    <input
      className={box}
      onChange={(e) => onChange(e.target.value)}
      type="text"
      value={value === undefined || value === null ? "" : String(value)}
    />
  );
}

/** Checks a value against the input's limits; returns an error or null */
function invalid(input: PineInput, v: unknown): string | null {
  if (
    input.type !== "int" &&
    input.type !== "float" &&
    input.type !== "price"
  ) {
    return null;
  }
  if (typeof v !== "number" || Number.isNaN(v)) {
    return "Número inválido";
  }
  if (input.type === "int" && !Number.isInteger(v)) {
    return "Use um número inteiro";
  }
  if (input.minval !== undefined && v < input.minval) {
    return `Mínimo ${input.minval}`;
  }
  if (input.maxval !== undefined && v > input.maxval) {
    return `Máximo ${input.maxval}`;
  }
  return null;
}

export function PineInputsDialog({
  script,
  onClose,
}: {
  script: PineScript | null;
  onClose: () => void;
}) {
  const [meta, setMeta] = useState<PineInput[] | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});

  // Reload only for another script or new code (not on every sync)
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!script) {
      return;
    }
    let live = true;
    setMeta(null);
    pineInputs(script.source).then((list) => {
      if (!live) {
        return;
      }
      setMeta(list);
      const start: Record<string, unknown> = {};
      for (const i of list) {
        start[keyOf(i)] = script.inputs?.[keyOf(i)] ?? i.defval;
      }
      setValues(start);
    });
    return () => {
      live = false;
    };
  }, [script?.id, script?.source]);

  const groups = useMemo(() => {
    const out: { name: string; items: PineInput[] }[] = [];
    for (const i of meta ?? []) {
      const name = i.group ?? "";
      let g = out.find((x) => x.name === name);
      if (!g) {
        g = { name, items: [] };
        out.push(g);
      }
      g.items.push(i);
    }
    return out;
  }, [meta]);

  if (!script) {
    return null;
  }
  const errors = (meta ?? []).map((i) => invalid(i, values[keyOf(i)]));
  const hasError = errors.some(Boolean);

  const apply = () => {
    const changed: Record<string, unknown> = {};
    for (const i of meta ?? []) {
      const v = values[keyOf(i)];
      if (v !== i.defval) {
        changed[keyOf(i)] = v;
      }
    }
    setPineInputs(script.id, changed);
    onClose();
  };

  const reset = () => {
    const start: Record<string, unknown> = {};
    for (const i of meta ?? []) {
      start[keyOf(i)] = i.defval;
    }
    setValues(start);
  };

  return createPortal(
    <>
      <button
        aria-label="Fechar"
        className="fixed inset-0 z-[85] cursor-default bg-black/30"
        onClick={onClose}
        type="button"
      />
      <div
        aria-label={`Configurações de ${script.name}`}
        aria-modal="true"
        className="fixed inset-x-0 bottom-0 z-[86] flex max-h-[85dvh] flex-col rounded-t-[24px] border-t bg-background shadow-2xl md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-[420px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:border"
        role="dialog"
      >
        <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold text-base">{script.name}</h2>
            <p className="text-muted-foreground text-xs">Entradas</p>
          </div>
          <button
            aria-label="Fechar"
            className="flex size-9 items-center justify-center rounded-full border active:bg-muted"
            onClick={onClose}
            type="button"
          >
            <Icon className="size-4" name="IconCrossMedium" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {meta === null ? (
            <p className="py-6 text-center text-muted-foreground text-sm">
              Lendo o script…
            </p>
          ) : meta.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground text-sm">
              Este script não tem entradas (input.*). Edite o código no Pine
              Editor para mudar os valores.
            </p>
          ) : (
            groups.map((g) => (
              <section className="mb-3" key={g.name}>
                {g.name ? (
                  <h3 className="mb-1.5 font-semibold text-muted-foreground text-xs uppercase tracking-wide">
                    {g.name}
                  </h3>
                ) : null}
                <div className="space-y-2.5">
                  {g.items.map((i) => {
                    const err = errors[(meta ?? []).indexOf(i)];
                    const inline = i.type === "bool" || i.type === "color";
                    return (
                      <label
                        className={cn(
                          "block text-sm",
                          inline && "flex items-center justify-between gap-3"
                        )}
                        key={i.id}
                        title={i.tooltip}
                      >
                        <span
                          className={cn(
                            !inline && "mb-1 block text-muted-foreground"
                          )}
                        >
                          {keyOf(i)}
                        </span>
                        <Field
                          input={i}
                          onChange={(v) =>
                            setValues((cur) => ({ ...cur, [keyOf(i)]: v }))
                          }
                          value={values[keyOf(i)]}
                        />
                        {err ? (
                          <span className="mt-1 block text-destructive text-xs">
                            {err}
                          </span>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
          <button
            className="rounded-lg px-3 py-2 text-sm active:bg-muted disabled:opacity-40"
            disabled={!meta?.length}
            onClick={reset}
            type="button"
          >
            Padrão
          </button>
          <button
            className="ml-auto rounded-lg border px-3 py-2 text-sm active:bg-muted"
            onClick={onClose}
            type="button"
          >
            Cancelar
          </button>
          <button
            className="rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground text-sm active:opacity-80 disabled:opacity-40"
            disabled={!meta?.length || hasError}
            onClick={apply}
            type="button"
          >
            Aplicar
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}
