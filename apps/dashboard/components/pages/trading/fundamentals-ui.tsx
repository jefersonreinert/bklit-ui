"use client";

import type { ReactNode } from "react";
import { appLocale } from "@/lib/i18n/locale";
import { cn } from "@/lib/utils";

/** Shared bits of the company cards (dashboard colour, formats, layout). */

export const COLOR = "var(--kpi-1)";
export const SOFT = "color-mix(in oklab, var(--kpi-1) 35%, transparent)";

export const compact = (n: number | null, currency = "") => {
  if (n == null) {
    return "—";
  }
  const s = new Intl.NumberFormat(appLocale(), {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
  return currency ? `${s} ${currency}` : s;
};
export const ratio = (n: number | null, d = 2) =>
  n == null ? "—" : n.toLocaleString(appLocale(), { maximumFractionDigits: d });
export const percent = (n: number | null) =>
  n == null
    ? "—"
    : `${(n * 100).toLocaleString(appLocale(), { maximumFractionDigits: 1 })}%`;

/** Values in billions or millions, so axis and tooltip read well. */
export function scaleOf(values: (number | null)[]) {
  const max = Math.max(0, ...values.map((v) => Math.abs(v ?? 0)));
  return max >= 1e9
    ? { div: 1e9, unit: "bilhões" }
    : { div: 1e6, unit: "milhões" };
}

export const scaled = (v: number | null, div: number) =>
  v == null ? 0 : Math.round((v / div) * 100) / 100;

export const dateLabel = (sec: number | null) =>
  sec
    ? new Date(sec * 1000).toLocaleDateString(appLocale(), {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

export function Card({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="font-semibold text-lg">{title}</h3>
        {aside ? (
          <span className="text-muted-foreground text-xs">{aside}</span>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function Row({
  label,
  value,
  unit,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 text-[15px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium tabular-nums">
        {value}
        {unit && value !== "—" ? (
          <span className="ml-1 text-muted-foreground text-xs">{unit}</span>
        ) : null}
      </span>
    </div>
  );
}

export type Freq = "annual" | "quarterly";

/** Anual / Trimestral switch of the statement cards. */
export function FreqToggle({
  value,
  onChange,
}: {
  value: Freq;
  onChange: (f: Freq) => void;
}) {
  return (
    <div className="mb-3 flex rounded-xl bg-muted p-0.5 text-sm">
      {(
        [
          ["annual", "Anual"],
          ["quarterly", "Trimestral"],
        ] as [Freq, string][]
      ).map(([f, label]) => (
        <button
          aria-pressed={value === f}
          className={cn(
            "flex-1 rounded-[10px] py-1.5 font-medium transition-colors",
            value === f
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground"
          )}
          key={f}
          onClick={() => onChange(f)}
          type="button"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Metric({
  label,
  value,
  align,
}: {
  label: string;
  value: string;
  align?: "end";
}) {
  return (
    <div className={cn(align === "end" && "text-right")}>
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-semibold tabular-nums">{value}</p>
    </div>
  );
}
