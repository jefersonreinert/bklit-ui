"use client";

import { type FormEvent, useRef, useState } from "react";
import { Icon } from "@/lib/icons";
import { toggleTfStar, useTfStars } from "@/lib/markets/chart-extras";
import { parseTimeframe, tfLabel, tfName } from "@/lib/markets/timeframe";
import {
  addTfFavorite,
  removeTfFavorite,
  setTfAlignUtc,
  type TfOption,
  TIMEFRAMES,
  tfOptions,
  useTrading,
} from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { FloatingMenu } from "./chart-menus";

/**
 * TradingView-like interval dropdown: every interval grouped (ticks,
 * seconds, minutes, hours, days), a star puts it on the top bar, extra
 * suggestions one click away, and a field for any custom interval.
 */

const GROUPS: { id: string; name: string }[] = [
  { id: "T", name: "Ticks" },
  { id: "s", name: "Segundos" },
  { id: "m", name: "Minutos" },
  { id: "h", name: "Horas" },
  { id: "D", name: "Dias, semanas e meses" },
];

const SUGGESTIONS = ["100T", "1s", "5s", "15s", "30s", "3m", "10m", "45m", "2h", "3h", "6h", "12h", "2D", "3D"];

const PRESET_GROUP: Record<string, string> = {
  "1m": "m",
  "5m": "m",
  "15m": "m",
  "30m": "m",
  "1h": "h",
  "4h": "h",
  D: "D",
  W: "D",
  M: "D",
};

function groupOf(id: string) {
  if (PRESET_GROUP[id]) {
    return PRESET_GROUP[id];
  }
  const tf = parseTimeframe(id);
  if (!tf) {
    return "m";
  }
  return tf.unit === "W" || tf.unit === "M" ? "D" : tf.unit;
}

/** Intervals shown on the top bar: starred ones (default: all). */
export function useBarIntervals(current: string): TfOption[] {
  const { tfFavorites } = useTrading();
  const { ids } = useTfStars();
  const all = tfOptions(tfFavorites);
  if (!ids) {
    return all;
  }
  return all.filter((o) => ids.includes(o.id) || o.id === current);
}

export function IntervalMenu({
  tf,
  onTf,
}: {
  tf: string;
  onTf: (id: string) => void;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const { tfFavorites, tfAlignUtc } = useTrading();
  const { ids } = useTfStars();
  const options = tfOptions(tfFavorites);
  const allIds = options.map((o) => o.id);
  const starred = (id: string) => (ids ? ids.includes(id) : true);
  const [text, setText] = useState("");
  const parsed = text.trim() ? parseTimeframe(text) : null;
  const pick = (id: string) => {
    onTf(id);
    setRect(null);
  };
  const add = (id: string, star = true) => {
    addTfFavorite(id);
    if (star && ids && !ids.includes(id)) {
      toggleTfStar(id, allIds);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (parsed) {
      add(parsed.id);
      setText("");
      pick(parsed.id);
    }
  };
  const extra = SUGGESTIONS.filter((s) => !allIds.includes(s));

  const body = (
    <div className="pb-1">
      {GROUPS.map((g) => {
        const rows = options.filter((o) => groupOf(o.id) === g.id);
        if (rows.length === 0) {
          return null;
        }
        return (
          <div key={g.id}>
            <div className="px-2.5 pt-2 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
              {g.name}
            </div>
            {rows.map((o) => (
              <div
                className={cn(
                  "group flex h-8 items-center rounded-lg pr-1 hover:bg-foreground/[0.07]",
                  o.id === tf && "bg-foreground/[0.09]"
                )}
                key={o.id}
              >
                <button
                  className="flex h-full min-w-0 flex-1 items-center gap-2 px-2.5 text-left"
                  onClick={() => pick(o.id)}
                  type="button"
                >
                  <span className="w-9 shrink-0 font-semibold text-[12px] tabular-nums">{o.label}</span>
                  <span className="truncate text-muted-foreground text-[12px]">{o.name}</span>
                </button>
                {o.custom ? (
                  <button
                    aria-label={`Remover ${o.name}`}
                    className="flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100"
                    onClick={() => removeTfFavorite(o.id)}
                    title="Remover intervalo"
                    type="button"
                  >
                    ×
                  </button>
                ) : null}
                <button
                  aria-label={starred(o.id) ? "Tirar da barra" : "Mostrar na barra"}
                  className={cn(
                    "flex size-6 items-center justify-center rounded",
                    starred(o.id) ? "text-amber-500" : "text-muted-foreground/40 hover:text-muted-foreground"
                  )}
                  onClick={() => toggleTfStar(o.id, allIds)}
                  title={starred(o.id) ? "Na barra superior · clique para tirar" : "Mostrar na barra superior"}
                  type="button"
                >
                  <Icon className="size-3.5" name="IconStar" />
                </button>
              </div>
            ))}
          </div>
        );
      })}
      {extra.length > 0 ? (
        <>
          <div className="px-2.5 pt-2 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Sugestões
          </div>
          <div className="flex flex-wrap gap-1 px-2 pb-1">
            {extra.map((s) => {
              const p = parseTimeframe(s);
              return (
                <button
                  className="rounded-md border px-2 py-0.5 text-[12px] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
                  key={s}
                  onClick={() => {
                    add(s);
                    pick(p?.id ?? s);
                  }}
                  title={p ? `Adicionar ${tfName(p)}` : s}
                  type="button"
                >
                  + {p ? tfLabel(p) : s}
                </button>
              );
            })}
          </div>
        </>
      ) : null}
      <form className="mx-1.5 mt-2 flex items-center gap-1.5" onSubmit={submit}>
        <input
          aria-invalid={text.trim() !== "" && !parsed}
          className={cn(
            "h-8 min-w-0 flex-1 rounded-lg border bg-transparent px-2.5 text-[12px] outline-none focus:ring-2 focus:ring-ring",
            text.trim() !== "" && !parsed && "border-destructive"
          )}
          onChange={(e) => setText(e.target.value)}
          placeholder="Personalizado: 2s, 7m, 3h, 100T…"
          value={text}
        />
        <button
          className="h-8 rounded-lg bg-foreground px-3 font-medium text-[12px] text-background disabled:opacity-40"
          disabled={!parsed}
          type="submit"
        >
          {parsed ? `+ ${tfLabel(parsed)}` : "Adicionar"}
        </button>
      </form>
      <div className="mx-1.5 mt-2 flex items-center justify-between rounded-lg bg-foreground/[0.05] px-2.5 py-1.5 text-[11px] text-muted-foreground">
        <span>Início das velas personalizadas</span>
        <button
          className="rounded-md bg-background px-2 py-0.5 font-medium text-foreground shadow-sm"
          onClick={() => setTfAlignUtc(!tfAlignUtc)}
          type="button"
        >
          {tfAlignUtc ? "UTC" : "Corretora"}
        </button>
      </div>
      <p className="px-2.5 pt-2 text-[10.5px] text-muted-foreground/80">
        Dica: com o gráfico em foco, digite um número (ex.: 15, 4h) e Enter.
      </p>
    </div>
  );

  return (
    <>
      <button
        aria-expanded={rect !== null}
        aria-label="Todos os intervalos"
        className="flex h-8 w-6 shrink-0 items-center justify-center rounded-md text-foreground/70 hover:bg-foreground/10 hover:text-foreground"
        onClick={() => setRect(rect ? null : (btn.current?.getBoundingClientRect() ?? null))}
        ref={btn}
        title="Todos os intervalos · estrela coloca na barra"
        type="button"
      >
        <Icon className={cn("size-3.5 transition-transform", rect ? "rotate-90" : "-rotate-90")} name="IconChevronLeft" />
      </button>
      {rect ? (
        <FloatingMenu
          entries={[{ kind: "custom", node: body }]}
          onClose={() => setRect(null)}
          where={{ rect }}
          width={280}
        />
      ) : null}
    </>
  );
}

export const PRESET_IDS = TIMEFRAMES.map((t) => t.id);
