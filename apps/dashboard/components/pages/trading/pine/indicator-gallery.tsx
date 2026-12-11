"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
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
 * search and categories. Drawings use a soft palette per theme (--art-1..5
 * in globals.css), so they follow light, beige and dark.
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

// ─── Drawings (80×44, theme palette --art-1..5) ─────────────────────────────

const BLUE = "var(--art-1)";
const PINK = "var(--art-2)";
const GOLD = "var(--art-3)";
const MINT = "var(--art-4)";
const VIOLET = "var(--art-5)";
const INK = "var(--art-ink)";
const MUTED = "var(--muted-foreground)";

/** Prefix for gradient ids, unique per drawing. */
type Draw = (id: (name: string) => string) => ReactNode;

function Art({ draw }: { draw: Draw }) {
  const uid = useId().replace(/:/g, "");
  const id = (name: string) => `${uid}-${name}`;
  return (
    <svg
      aria-hidden="true"
      className="h-12 w-[5.5rem] overflow-visible"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 80 44"
    >
      {draw(id)}
    </svg>
  );
}

/** Vertical fade (colour at the top → transparent). */
const FadeV = ({
  id,
  color,
  from = 0.45,
}: {
  id: string;
  color: string;
  from?: number;
}) => (
  <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
    <stop offset="0" stopColor={color} stopOpacity={from} />
    <stop offset="1" stopColor={color} stopOpacity={0} />
  </linearGradient>
);

/** Horizontal fade (transparent on the left → colour). */
const FadeH = ({ id, color }: { id: string; color: string }) => (
  <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
    <stop offset="0" stopColor={color} stopOpacity={0.05} />
    <stop offset="0.6" stopColor={color} stopOpacity={0.8} />
    <stop offset="1" stopColor={color} stopOpacity={1} />
  </linearGradient>
);

/** A dot with a soft halo, like a live point. */
const Glow = ({ x, y, color }: { x: number; y: number; color: string }) => (
  <g>
    <circle cx={x} cy={y} fill={color} opacity={0.22} r={4.5} />
    <circle cx={x} cy={y} fill={color} r={1.9} />
  </g>
);

const WIGGLE =
  "M2 30 L7 27 L11 29 L16 24 L20 26 L25 21 L29 23 L34 18 L38 21 L43 16 L47 19 L52 14 L56 17 L61 12 L65 15 L70 10 L74 13 L78 9";

const Wiggle = ({ opacity = 0.45 }: { opacity?: number }) => (
  <path d={WIGGLE} opacity={opacity} stroke={MUTED} strokeWidth={0.9} />
);

/** Dotted horizontal guide. */
const Guide = ({ y, opacity = 0.45 }: { y: number; opacity?: number }) => (
  <path
    d={`M2 ${y} H78`}
    opacity={opacity}
    stroke={MUTED}
    strokeDasharray="1.5 2.5"
    strokeWidth={0.7}
  />
);

const ART: Record<string, Draw> = {
  sma: (id) => (
    <>
      <defs>
        <FadeV color={BLUE} id={id("a")} />
        <FadeH color={BLUE} id={id("l")} />
      </defs>
      <Wiggle />
      <path
        d="M2 31 C18 29 26 24 38 21 S62 13 78 10 L78 44 L2 44 Z"
        fill={`url(#${id("a")})`}
      />
      <path
        d="M2 31 C18 29 26 24 38 21 S62 13 78 10"
        stroke={`url(#${id("l")})`}
        strokeWidth={1.8}
      />
      <Glow color={BLUE} x={78} y={10} />
    </>
  ),
  ema: (id) => (
    <>
      <defs>
        <FadeH color={PINK} id={id("l")} />
      </defs>
      {[
        [4, 31],
        [9, 27],
        [13, 30],
        [18, 24],
        [22, 27],
        [27, 21],
        [31, 24],
        [36, 18],
        [40, 22],
        [45, 15],
        [49, 19],
        [54, 13],
        [58, 17],
        [63, 11],
        [67, 15],
        [72, 9],
      ].map(([x, y]) => (
        <circle cx={x} cy={y} fill={MUTED} key={x} opacity={0.55} r={0.9} />
      ))}
      <path
        d="M2 30 C14 28 22 25 32 21 S56 13 76 9"
        opacity={0.25}
        stroke={PINK}
        strokeWidth={5}
      />
      <path
        d="M2 30 C14 28 22 25 32 21 S56 13 76 9"
        stroke={`url(#${id("l")})`}
        strokeWidth={1.8}
      />
      <Glow color={PINK} x={76} y={9} />
    </>
  ),
  cross: (id) => (
    <>
      <defs>
        <FadeH color={BLUE} id={id("b")} />
        <FadeH color={GOLD} id={id("g")} />
        <FadeV color={GOLD} from={0.3} id={id("a")} />
      </defs>
      <path
        d="M2 14 C20 16 30 22 40 23 S62 30 78 32"
        stroke={`url(#${id("b")})`}
        strokeWidth={1.6}
      />
      <path
        d="M2 34 C20 32 30 26 40 23 S60 12 78 8 L78 44 L2 44 Z"
        fill={`url(#${id("a")})`}
      />
      <path
        d="M2 34 C20 32 30 26 40 23 S60 12 78 8"
        stroke={`url(#${id("g")})`}
        strokeWidth={1.8}
      />
      <circle
        cx={40}
        cy={23}
        r={5}
        stroke={INK}
        strokeDasharray="1.5 1.5"
        strokeWidth={0.8}
      />
      <Glow color={GOLD} x={40} y={23} />
      <path d="M40 36 L37.5 40 H42.5 Z" fill={MINT} />
    </>
  ),
  bollinger: (id) => (
    <>
      <defs>
        <FadeV color={VIOLET} from={0.35} id={id("a")} />
      </defs>
      <path
        d="M2 18 C16 14 26 8 40 9 S64 4 78 3 L78 25 C64 26 52 30 40 31 S16 34 2 36 Z"
        fill={`url(#${id("a")})`}
      />
      <path
        d="M2 18 C16 14 26 8 40 9 S64 4 78 3"
        stroke={VIOLET}
        strokeWidth={1.3}
      />
      <path
        d="M2 36 C16 34 26 31 40 31 S64 26 78 25"
        stroke={VIOLET}
        strokeWidth={1.3}
      />
      <path
        d="M2 27 C16 24 26 20 40 20 S64 15 78 14"
        opacity={0.7}
        stroke={INK}
        strokeDasharray="2 2"
        strokeWidth={0.8}
      />
      <Wiggle opacity={0.55} />
      <Glow color={PINK} x={20} y={11} />
      <Glow color={MINT} x={52} y={29} />
    </>
  ),
  donchian: (id) => (
    <>
      <defs>
        <linearGradient id={id("a")} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={MINT} stopOpacity={0.3} />
          <stop offset="1" stopColor={PINK} stopOpacity={0.3} />
        </linearGradient>
      </defs>
      <path
        d="M2 16 H20 V11 H44 V6 H78 V22 H52 V28 H28 V34 H2 Z"
        fill={`url(#${id("a")})`}
      />
      <path d="M2 16 H20 V11 H44 V6 H78" stroke={MINT} strokeWidth={1.5} />
      <path d="M2 34 H28 V28 H52 V22 H78" stroke={PINK} strokeWidth={1.5} />
      <Wiggle opacity={0.6} />
      <Glow color={MINT} x={44} y={6} />
    </>
  ),
  rsi: (id) => (
    <>
      <defs>
        <FadeV color={PINK} from={0.3} id={id("t")} />
        <linearGradient id={id("b")} x1="0" x2="0" y1="1" y2="0">
          <stop offset="0" stopColor={MINT} stopOpacity={0.3} />
          <stop offset="1" stopColor={MINT} stopOpacity={0} />
        </linearGradient>
      </defs>
      <rect fill={`url(#${id("t")})`} height={10} width={76} x={2} y={2} />
      <rect fill={`url(#${id("b")})`} height={10} width={76} x={2} y={32} />
      <Guide y={12} />
      <Guide y={32} />
      <path
        d="M2 24 C8 14 12 6 18 9 S26 30 32 34 S42 22 48 16 S58 6 62 10 S70 30 78 26"
        stroke={GOLD}
        strokeWidth={1.7}
      />
      <Glow color={PINK} x={18} y={9} />
      <Glow color={MINT} x={32} y={34} />
      <Glow color={PINK} x={62} y={10} />
    </>
  ),
  macd: (id) => (
    <>
      <defs>
        <FadeV color={MINT} from={1} id={id("u")} />
        <linearGradient id={id("d")} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={PINK} stopOpacity={0.1} />
          <stop offset="1" stopColor={PINK} stopOpacity={0.9} />
        </linearGradient>
      </defs>
      <Guide opacity={0.6} y={26} />
      {[-3, -5, -7, -6, -3, -1, 2, 4, 7, 10, 13, 15, 12, 9].map((h, i) => {
        const x = 4 + i * 5.3;
        return (
          <rect
            fill={h > 0 ? `url(#${id("u")})` : `url(#${id("d")})`}
            height={Math.abs(h)}
            key={x}
            opacity={0.35 + (i / 14) * 0.65}
            rx={0.8}
            width={3.4}
            x={x}
            y={h > 0 ? 26 - h : 26}
          />
        );
      })}
      <path
        d="M2 30 C14 34 22 32 32 26 S52 10 78 12"
        stroke={BLUE}
        strokeWidth={1.4}
      />
      <path
        d="M2 26 C16 30 26 31 38 26 S58 16 78 16"
        stroke={GOLD}
        strokeDasharray="2.5 1.8"
        strokeWidth={1.1}
      />
    </>
  ),
  stoch: () => (
    <>
      <Guide y={10} />
      <Guide y={34} />
      <path
        d="M2 30 C8 12 14 8 20 12 S28 34 36 34 S46 10 54 9 S66 30 78 22"
        stroke={VIOLET}
        strokeWidth={1.7}
      />
      <path
        d="M2 34 C10 20 16 12 24 15 S32 32 40 31 S50 14 58 12 S70 26 78 27"
        opacity={0.85}
        stroke={GOLD}
        strokeDasharray="1 2"
        strokeWidth={1.6}
      />
      <Glow color={VIOLET} x={20} y={12} />
      <Glow color={GOLD} x={40} y={31} />
      <Glow color={VIOLET} x={54} y={9} />
    </>
  ),
  atr: (id) => (
    <>
      <defs>
        <FadeV color={GOLD} from={1} id={id("g")} />
      </defs>
      <Guide y={38} />
      {[3, 4, 3, 5, 4, 6, 5, 8, 11, 15, 20, 26, 22, 17].map((h, i) => {
        const x = 4 + i * 5.3;
        const hot = i > 7;
        return (
          <rect
            fill={hot ? `url(#${id("g")})` : MUTED}
            height={h}
            key={x}
            opacity={hot ? 1 : 0.45}
            rx={0.8}
            width={3.4}
            x={x}
            y={38 - h}
          />
        );
      })}
      <Glow color={GOLD} x={64.5} y={9} />
    </>
  ),
  script: (id) => (
    <>
      <defs>
        <FadeH color={BLUE} id={id("b")} />
      </defs>
      {[0, 1, 2, 3, 4, 5, 6].map((r) =>
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((c) => (
          <rect
            fill={MUTED}
            height={1.6}
            key={`${r}-${c}`}
            opacity={((r * 7 + c * 3) % 5) * 0.06 + 0.06}
            width={1.6}
            x={8 + c * 5.6}
            y={6 + r * 5}
          />
        ))
      )}
      <path d="M30 13 L21 22 L30 31" stroke={VIOLET} strokeWidth={2} />
      <path d="M50 13 L59 22 L50 31" stroke={PINK} strokeWidth={2} />
      <path d="M44 10 L36 34" stroke={`url(#${id("b")})`} strokeWidth={1.8} />
      <Glow color={GOLD} x={64} y={10} />
    </>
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
        <Art draw={ART[art] ?? (ART.script as Draw)} />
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
