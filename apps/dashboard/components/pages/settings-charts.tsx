"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  BarXAxis,
  DEFAULT_CHART_FILL_STYLE,
  Grid,
  PATTERN_PRESETS,
  type PatternPresetFamily,
  renderPatternPreset,
} from "@bklitui/ui/charts";
import { useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Icon } from "@/lib/icons";
import {
  type SaveResult,
  savePreferences,
  setPreferences,
  usePreferences,
} from "@/lib/preferences";
import type { ChartFillPrefs } from "@/lib/preferences-fonts";
import { cn } from "@/lib/utils";
import { SaveStatus } from "./settings-status";

/**
 * Configurações → Gráficos: how chart areas and bars are filled in the
 * whole app — each chart's own look, a gradient, a flat colour or one of
 * the 29 pattern textures (adapted from Nucleo's free SVG patterns, via
 * bklit), with size, intensity and an optional colour wash underneath.
 */

const MODES: { id: ChartFillPrefs["mode"]; label: string; note: string }[] = [
  { id: "default", label: "Original", note: "Cada gráfico com o seu visual" },
  { id: "gradient", label: "Gradiente", note: "Cor que desbota para baixo" },
  { id: "solid", label: "Sólido", note: "Cor lisa" },
  { id: "pattern", label: "Textura", note: "Linhas, pontos, grades…" },
];

const FAMILIES: Record<PatternPresetFamily, string> = {
  lines: "Linhas",
  grids: "Grades",
  dashed: "Tracejados",
  dots: "Pontos",
  circles: "Círculos",
  tiles: "Blocos e xadrez",
};

const SAMPLE = [
  { m: "Jan", a: 42, b: 24 },
  { m: "Fev", a: 55, b: 31 },
  { m: "Mar", a: 48, b: 36 },
  { m: "Abr", a: 70, b: 40 },
  { m: "Mai", a: 64, b: 52 },
  { m: "Jun", a: 82, b: 47 },
  { m: "Jul", a: 76, b: 58 },
].map((d, i) => ({ ...d, date: new Date(2026, i, 1) }));

const current = (p: ChartFillPrefs | undefined): ChartFillPrefs => ({
  mode: p?.mode ?? DEFAULT_CHART_FILL_STYLE.mode,
  pattern: p?.pattern ?? DEFAULT_CHART_FILL_STYLE.pattern,
  scale: p?.scale ?? DEFAULT_CHART_FILL_STYLE.scale,
  opacity: p?.opacity ?? DEFAULT_CHART_FILL_STYLE.opacity,
  tint: p?.tint ?? DEFAULT_CHART_FILL_STYLE.tint,
});

function Swatch({ id, active, label, onClick }: { id: string; active: boolean; label: string; onClick: () => void }) {
  const svgId = `swatch-${id}`;
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "relative flex aspect-square items-center justify-center rounded-xl border bg-card p-1.5 transition-colors hover:bg-muted/50",
        active && "border-foreground ring-1 ring-foreground"
      )}
      onClick={onClick}
      title={label}
      type="button"
    >
      <svg aria-hidden="true" className="size-full rounded-md text-foreground/70" viewBox="0 0 48 48">
        {renderPatternPreset(id as never, svgId, { color: "currentColor" })}
        <rect fill={`url(#${svgId})`} height="48" width="48" />
      </svg>
      {active ? (
        <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background">
          <Icon className="size-3" name="IconCheckmark1" />
        </span>
      ) : null}
    </button>
  );
}

export function ChartsCard() {
  const prefs = usePreferences();
  const fill = current(prefs.chartFill);
  const [status, setStatus] = useState<SaveResult | "saving" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const change = (patch: Partial<ChartFillPrefs>, now = false) => {
    const next = { ...fill, ...patch };
    setPreferences({ chartFill: next });
    if (timer.current) {
      clearTimeout(timer.current);
    }
    const save = async () => {
      setStatus("saving");
      setStatus(await savePreferences({ chartFill: next }));
    };
    if (now) {
      void save();
    } else {
      timer.current = setTimeout(save, 600);
    }
  };

  const families = Object.keys(FAMILIES) as PatternPresetFamily[];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4" name="IconLineChart2" />
          Gráficos
        </CardTitle>
        <CardDescription>
          Como as áreas e barras dos gráficos são preenchidas em todo o app: gradiente, cor lisa
          ou uma textura. A mudança é imediata e fica salva.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SaveStatus status={status} />

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MODES.map((m) => {
            const active = fill.mode === m.id;
            return (
              <button
                aria-pressed={active}
                className={cn(
                  "flex flex-col items-start gap-0.5 rounded-xl border p-3 text-left transition-colors hover:bg-muted/50",
                  active && "border-foreground bg-muted/40 ring-1 ring-foreground"
                )}
                key={m.id}
                onClick={() => change({ mode: m.id }, true)}
                type="button"
              >
                <span className="font-medium text-sm">{m.label}</span>
                <span className="text-muted-foreground text-xs">{m.note}</span>
              </button>
            );
          })}
        </div>

        {/* Live preview: real charts, following the choice */}
        <div className="grid gap-3 rounded-2xl border bg-muted/20 p-3 sm:grid-cols-2">
          <div className="min-w-0">
            <AreaChart aspectRatio="2 / 1" data={SAMPLE} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
              <Grid horizontal />
              <Area dataKey="a" fill="var(--chart-1)" stroke="var(--chart-1)" strokeWidth={2} />
              <Area dataKey="b" fill="var(--chart-3)" stroke="var(--chart-3)" strokeWidth={2} />
            </AreaChart>
          </div>
          <div className="min-w-0">
            <BarChart aspectRatio="2 / 1" data={SAMPLE} xDataKey="m">
              <Grid horizontal />
              <Bar dataKey="a" fill="var(--chart-1)" lineCap={4} />
              <Bar dataKey="b" fill="var(--chart-3)" lineCap={4} />
              <BarXAxis />
            </BarChart>
          </div>
        </div>

        {fill.mode === "pattern" ? (
          <div className="flex flex-col gap-4">
            {families.map((f) => (
              <div className="flex flex-col gap-2" key={f}>
                <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                  {FAMILIES[f]}
                </span>
                <div className="grid grid-cols-5 gap-2 sm:grid-cols-8">
                  {PATTERN_PRESETS.filter((p) => p.family === f).map((p) => (
                    <Swatch
                      active={fill.pattern === p.id}
                      id={p.id}
                      key={p.id}
                      label={p.label}
                      onClick={() => change({ pattern: p.id }, true)}
                    />
                  ))}
                </div>
              </div>
            ))}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Tamanho da textura</span>
                  <span className="font-medium tabular-nums">{fill.scale}×</span>
                </span>
                <input
                  className="w-full accent-foreground"
                  max={3}
                  min={1}
                  onChange={(e) => change({ scale: Number(e.target.value) })}
                  step={0.5}
                  type="range"
                  value={fill.scale}
                />
              </label>
              <label className="flex flex-col gap-2">
                <span className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Intensidade</span>
                  <span className="font-medium tabular-nums">{Math.round(fill.opacity * 100)}%</span>
                </span>
                <input
                  className="w-full accent-foreground"
                  max={1}
                  min={0.2}
                  onChange={(e) => change({ opacity: Number(e.target.value) })}
                  step={0.05}
                  type="range"
                  value={fill.opacity}
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input checked={fill.tint} onChange={(e) => change({ tint: e.target.checked }, true)} type="checkbox" />
              Gradiente da cor por baixo da textura
            </label>
            <p className="text-muted-foreground text-xs">
              Texturas adaptadas dos padrões SVG gratuitos da Nucleo (via bklit).
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
