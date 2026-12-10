"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/lib/icons";
import {
  newPineScript,
  PINE_TEMPLATES,
  type PineScript,
  pineTitle,
  savePineScript,
  setPineOnChart,
  usePineScripts,
} from "@/lib/markets/pine";
import { cn } from "@/lib/utils";
import { HubIcon } from "../hub-icons";
import { PineInputsDialog } from "./pine-inputs";

/**
 * "Indicadores" as a gallery: a tile with a small drawing of each indicator,
 * search and categories. Drawings use the theme's colours (--draw-line,
 * --chart-*, muted text), so they follow light, beige and dark.
 */

type Category = "trend" | "volatility" | "oscillator";
type Filter = "all" | Category | "chart" | "mine";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "chart", label: "No gráfico" },
  { id: "trend", label: "Tendência" },
  { id: "volatility", label: "Volatilidade" },
  { id: "oscillator", label: "Osciladores" },
  { id: "mine", label: "Meus scripts" },
];

// ─── Drawings (80×44, stroke in theme colours) ──────────────────────────────

const ACCENT = "var(--draw-line)";
const SECOND = "var(--chart-3)";
const PRICE = "var(--muted-foreground)";
const PRICE_PATH =
  "M2 30 L9 26 L14 29 L20 21 L26 24 L32 16 L38 20 L44 13 L50 17 L56 10 L62 14 L68 8 L74 11 L78 7";

function Art({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      className="h-11 w-20"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 80 44"
    >
      {children}
    </svg>
  );
}

const Price = ({ opacity = 0.55 }: { opacity?: number }) => (
  <path d={PRICE_PATH} opacity={opacity} stroke={PRICE} strokeWidth={1.2} />
);

const Guides = () => (
  <g opacity={0.5} stroke={PRICE} strokeDasharray="2 3" strokeWidth={0.8}>
    <path d="M2 12 H78" />
    <path d="M2 32 H78" />
  </g>
);

const ART: Record<string, ReactNode> = {
  sma: (
    <Art>
      <Price />
      <path
        d="M2 29 C20 26 30 21 44 17 S66 10 78 9"
        stroke={ACCENT}
        strokeWidth={2}
      />
    </Art>
  ),
  ema: (
    <Art>
      <Price />
      <path
        d="M2 30 C12 27 18 24 26 22 S40 15 50 15 S66 9 78 8"
        stroke={ACCENT}
        strokeWidth={2}
      />
      <circle cx={78} cy={8} fill={ACCENT} r={2} />
    </Art>
  ),
  cross: (
    <Art>
      <path
        d="M2 32 C20 30 30 22 40 20 S62 12 78 6"
        stroke={ACCENT}
        strokeWidth={2}
      />
      <path
        d="M2 14 C22 16 32 20 40 20 S60 26 78 24"
        stroke={SECOND}
        strokeWidth={2}
      />
      <circle
        cx={40}
        cy={20}
        fill="var(--background)"
        r={3.2}
        stroke={ACCENT}
        strokeWidth={1.5}
      />
    </Art>
  ),
  bollinger: (
    <Art>
      <path
        d="M2 20 C20 14 34 6 50 6 S70 4 78 3 L78 22 C70 24 60 28 50 28 S20 34 2 38 Z"
        fill={ACCENT}
        opacity={0.14}
      />
      <path
        d="M2 20 C20 14 34 6 50 6 S70 4 78 3"
        stroke={SECOND}
        strokeWidth={1.2}
      />
      <path
        d="M2 38 C20 34 34 28 50 28 S70 24 78 22"
        stroke={SECOND}
        strokeWidth={1.2}
      />
      <path
        d="M2 29 C20 24 34 17 50 17 S70 13 78 12"
        stroke={ACCENT}
        strokeDasharray="3 2"
        strokeWidth={1.4}
      />
      <Price opacity={0.45} />
    </Art>
  ),
  donchian: (
    <Art>
      <path d="M2 18 H20 V12 H44 V6 H78" stroke={ACCENT} strokeWidth={1.6} />
      <path d="M2 36 H26 V30 H50 V24 H78" stroke={SECOND} strokeWidth={1.6} />
      <Price />
    </Art>
  ),
  rsi: (
    <Art>
      <Guides />
      <path
        d="M2 26 C8 18 12 10 18 12 S26 32 32 30 S40 16 46 14 S54 34 60 33 S70 10 78 9"
        stroke={ACCENT}
        strokeWidth={1.8}
      />
      <circle cx={18} cy={12} fill={ACCENT} r={1.8} />
      <circle cx={60} cy={33} fill={ACCENT} r={1.8} />
    </Art>
  ),
  macd: (
    <Art>
      <path d="M2 24 H78" opacity={0.4} stroke={PRICE} strokeWidth={0.8} />
      {[3, 5, 8, 6, 3, -2, -5, -7, -4, -1, 3, 7, 10, 8].map((h, i) => (
        <rect
          fill={h > 0 ? ACCENT : SECOND}
          height={Math.abs(h)}
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed drawing
          key={i}
          opacity={0.7}
          rx={0.6}
          width={3.4}
          x={4 + i * 5.3}
          y={h > 0 ? 24 - h : 24}
        />
      ))}
      <path
        d="M2 20 C14 12 22 14 30 24 S48 34 56 22 S70 10 78 12"
        stroke={ACCENT}
        strokeWidth={1.6}
      />
      <path
        d="M2 22 C14 16 24 16 32 22 S48 30 58 24 S70 14 78 14"
        stroke={SECOND}
        strokeWidth={1.2}
      />
    </Art>
  ),
  stoch: (
    <Art>
      <Guides />
      <path
        d="M2 30 L10 14 L18 10 L26 26 L34 34 L42 18 L50 9 L58 24 L66 33 L74 16 L78 12"
        stroke={ACCENT}
        strokeWidth={1.6}
      />
      <path
        d="M2 28 C10 20 16 12 22 14 S30 30 36 31 S46 14 52 13 S62 30 68 29 S76 18 78 16"
        stroke={SECOND}
        strokeDasharray="3 2"
        strokeWidth={1.3}
      />
    </Art>
  ),
  atr: (
    <Art>
      <path
        d="M2 36 C12 34 16 28 24 30 S36 22 44 24 S58 12 66 16 S74 8 78 8 L78 42 L2 42 Z"
        fill={ACCENT}
        opacity={0.14}
      />
      <path
        d="M2 36 C12 34 16 28 24 30 S36 22 44 24 S58 12 66 16 S74 8 78 8"
        stroke={ACCENT}
        strokeWidth={1.8}
      />
    </Art>
  ),
  script: (
    <Art>
      <Price opacity={0.35} />
      <path d="M30 14 L22 22 L30 30" stroke={ACCENT} strokeWidth={2} />
      <path d="M50 14 L58 22 L50 30" stroke={ACCENT} strokeWidth={2} />
      <path d="M43 11 L37 33" stroke={SECOND} strokeWidth={1.6} />
    </Art>
  ),
};

/** Short label, drawing and category of each built-in (by template name). */
const BUILTINS: Record<string, { label: string; art: string; cat: Category }> =
  {
    "Média móvel simples (SMA)": { label: "SMA", art: "sma", cat: "trend" },
    "Média móvel exponencial (EMA)": { label: "EMA", art: "ema", cat: "trend" },
    "Cruzamento de médias": { label: "Cruzamento", art: "cross", cat: "trend" },
    "Bandas de Bollinger": {
      label: "Bollinger",
      art: "bollinger",
      cat: "volatility",
    },
    "Canal de Donchian": {
      label: "Donchian",
      art: "donchian",
      cat: "volatility",
    },
    RSI: { label: "RSI", art: "rsi", cat: "oscillator" },
    MACD: { label: "MACD", art: "macd", cat: "oscillator" },
    Estocástico: { label: "Estocástico", art: "stoch", cat: "oscillator" },
    ATR: { label: "ATR", art: "atr", cat: "volatility" },
  };

const TILE =
  "group relative flex h-[7.5rem] flex-col items-center justify-center gap-2 rounded-2xl border px-2 pt-2 pb-3 text-center transition active:scale-[0.97]";

function Tile({
  label,
  art,
  on,
  onClick,
  title,
  actions,
}: {
  label: string;
  art: string;
  on: boolean;
  onClick: () => void;
  title: string;
  actions?: ReactNode;
}) {
  return (
    <div className="relative">
      <button
        aria-label={on ? `Remover ${title} do gráfico` : `Adicionar ${title}`}
        aria-pressed={on}
        className={cn(
          TILE,
          "w-full",
          on
            ? "border-foreground/50 bg-muted/70 pt-7 shadow-sm"
            : "bg-card/50 hover:bg-muted/50"
        )}
        onClick={onClick}
        title={title}
        type="button"
      >
        {ART[art] ?? ART.script}
        <span className="line-clamp-2 text-[14px] leading-tight">{label}</span>
      </button>
      {on ? (
        <span className="pointer-events-none absolute top-2 left-2 flex size-5 items-center justify-center rounded-full bg-foreground text-background">
          <Icon className="size-3.5" name="IconCheckmark1" />
        </span>
      ) : null}
      {actions ? (
        <span className="absolute top-1.5 right-1.5 flex gap-0.5">
          {actions}
        </span>
      ) : null}
    </div>
  );
}

function SmallButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      aria-label={label}
      className="flex size-7 items-center justify-center rounded-full bg-background/80 text-muted-foreground shadow-xs backdrop-blur hover:text-foreground"
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

/** A user's script on the chart from this template, if any. */
const fromTemplate = (scripts: PineScript[], source: string) =>
  scripts.find((s) => s.source === source);

/** "Indicadores": every indicator as a tile; tap adds or removes it. */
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
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [drag, setDrag] = useState(0);
  const start = useRef<number | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const q = query.trim().toLowerCase();
  const matches = (...texts: string[]) =>
    !q || texts.some((t) => t.toLowerCase().includes(q));

  const toggleTemplate = (name: string, source: string) => {
    const existing = fromTemplate(scripts, source);
    if (existing) {
      setPineOnChart(existing.id, !existing.onChart);
      return;
    }
    const s = newPineScript(pineTitle(source) ?? name, source);
    savePineScript({ ...s, onChart: true });
  };

  const templateSources = new Set(PINE_TEMPLATES.map((t) => t.source));
  const builtins = PINE_TEMPLATES.map((t) => ({
    ...t,
    meta: BUILTINS[t.name] ?? {
      label: t.name,
      art: "script",
      cat: "trend" as Category,
    },
    on: Boolean(fromTemplate(scripts, t.source)?.onChart),
  })).filter(
    (t) =>
      matches(t.name, t.meta.label) &&
      (filter === "all" ||
        filter === t.meta.cat ||
        (filter === "chart" && t.on))
  );
  const mine = scripts
    .filter((s) => !templateSources.has(s.source))
    .filter(
      (s) =>
        matches(s.name) &&
        (filter === "all" ||
          filter === "mine" ||
          (filter === "chart" && s.onChart))
    );
  const onChartCount = scripts.filter((s) => s.onChart).length;
  const empty = builtins.length === 0 && mine.length === 0;

  const scriptActions = (s: PineScript) => (
    <>
      <SmallButton
        label={`Configurações de ${s.name}`}
        onClick={() => setSettingsFor(s.id)}
      >
        <HubIcon className="size-3.5" name="settings" />
      </SmallButton>
      <SmallButton label={`Editar ${s.name}`} onClick={() => onEdit(s.id)}>
        <Icon className="size-3.5" name="IconPencil" />
      </SmallButton>
    </>
  );

  // Pull the header down to close (phone)
  const grab = {
    onPointerDown: (e: React.PointerEvent) => {
      if (window.innerWidth >= 768) {
        return;
      }
      start.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current !== null) {
        setDrag(Math.max(0, e.clientY - start.current));
      }
    },
    onPointerUp: () => {
      start.current = null;
      if (drag > 80) {
        onClose();
      }
      setDrag(0);
    },
  };

  return createPortal(
    <>
      <button
        aria-label="Fechar"
        className="fade-in fixed inset-0 z-[80] animate-in cursor-default bg-black/30"
        onClick={onClose}
        type="button"
      />
      <div
        aria-label="Indicadores"
        aria-modal="true"
        className="slide-in-from-bottom fixed inset-x-0 bottom-0 z-[81] flex h-[85dvh] animate-in flex-col rounded-t-[28px] border-t bg-background shadow-2xl duration-200 md:inset-x-auto md:right-4 md:bottom-4 md:h-[min(720px,calc(100dvh-2rem))] md:w-[460px] md:rounded-[28px] md:border"
        role="dialog"
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
      >
        <div className="shrink-0 touch-none px-4" {...grab}>
          <div className="mx-auto mt-2 mb-2 h-1.5 w-12 rounded-full bg-muted-foreground/30 md:opacity-0" />
          <div className="flex items-center justify-between pb-3">
            <h2 className="font-semibold text-2xl tracking-tight">
              Indicadores
            </h2>
            <button
              className="h-10 rounded-full bg-foreground px-5 font-medium text-background text-sm active:scale-[0.98]"
              onClick={onClose}
              onPointerDown={(e) => e.stopPropagation()}
              type="button"
            >
              Concluído
            </button>
          </div>
        </div>
        <div className="shrink-0 px-4">
          <label className="flex h-11 items-center gap-2.5 rounded-2xl bg-muted px-3.5">
            <Icon
              className="size-5 text-muted-foreground"
              name="IconMagnifyingGlass"
            />
            <input
              aria-label="Buscar indicadores"
              className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar indicadores"
              type="search"
              value={query}
            />
          </label>
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-3">
            {FILTERS.map((f) => (
              <button
                aria-pressed={filter === f.id}
                className={cn(
                  "h-9 shrink-0 whitespace-nowrap rounded-xl px-4 text-sm transition-colors",
                  filter === f.id
                    ? "bg-foreground font-medium text-background"
                    : "bg-muted/70 text-muted-foreground hover:text-foreground"
                )}
                key={f.id}
                onClick={() => setFilter(f.id)}
                type="button"
              >
                {f.label}
                {f.id === "chart" && onChartCount > 0 ? (
                  <span className="ml-1.5 tabular-nums opacity-70">
                    {onChartCount}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {empty && filter !== "mine" ? (
            <p className="py-10 text-center text-muted-foreground text-sm">
              {filter === "chart"
                ? "Nenhum indicador no gráfico. Toque num indicador para adicionar."
                : "Nenhum indicador encontrado."}
            </p>
          ) : null}
          <div className="grid grid-cols-3 gap-2.5">
            {builtins.map((t) => {
              const s = fromTemplate(scripts, t.source);
              return (
                <Tile
                  actions={s?.onChart ? scriptActions(s) : undefined}
                  art={t.meta.art}
                  key={t.name}
                  label={t.meta.label}
                  on={t.on}
                  onClick={() => toggleTemplate(t.name, t.source)}
                  title={t.name}
                />
              );
            })}
            {mine.map((s) => (
              <Tile
                actions={scriptActions(s)}
                art="script"
                key={s.id}
                label={s.name}
                on={s.onChart}
                onClick={() => setPineOnChart(s.id, !s.onChart)}
                title={s.name}
              />
            ))}
            {filter === "all" || filter === "mine" ? (
              <button
                className={cn(
                  TILE,
                  "border-dashed text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                )}
                onClick={() => onEdit(null)}
                type="button"
              >
                <span className="flex h-11 items-center">
                  <Icon className="size-7" name="IconPlusMedium" />
                </span>
                <span className="text-[14px] leading-tight">Novo script</span>
              </button>
            ) : null}
          </div>
          <p className="mt-4 px-1 text-center text-muted-foreground text-xs">
            Toque para adicionar ou tirar do gráfico. Nos que estão no gráfico,
            use <HubIcon className="inline size-3.5" name="settings" /> para
            ajustar e <Icon className="inline size-3.5" name="IconPencil" />{" "}
            para editar no Pine Editor.
          </p>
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
