"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Phone-first pieces of the count screen: a big counter with quick adds,
 * a progress bar and a confirm-twice link for destructive actions.
 */

/** Quick adds: a single bottle, a few, half a case, a case. */
const QUICK = [1, 2, 3, 6, 12];

export function BigStepper({
  value,
  onChange,
  min = 0,
  unit,
  autoFocus = false,
  onEnter,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  /** Word under the number ("garrafas"). */
  unit?: string;
  /** Focus the number when shown, so the phone keyboard opens at once. */
  autoFocus?: boolean;
  /** Enter / "OK" on the keyboard. */
  onEnter?: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(String(value));
  // Follow outside changes (buttons), not each keystroke
  // biome-ignore lint/correctness/useExhaustiveDependencies: text is read, not followed
  useEffect(() => {
    if (Number(text.replace(",", ".")) !== value) {
      setText(String(value));
    }
  }, [value]);
  useEffect(() => {
    if (!autoFocus) {
      return;
    }
    const el = ref.current;
    el?.focus({ preventScroll: true });
    el?.select();
    // Some phones open the sheet a moment later: try once more
    const t = setTimeout(() => {
      if (document.activeElement !== el) {
        el?.focus({ preventScroll: true });
        el?.select();
      }
    }, 350);
    return () => clearTimeout(t);
  }, [autoFocus]);
  const set = (v: number) =>
    onChange(Math.max(min, Math.round(v * 1000) / 1000));
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <button
          aria-label="Menos"
          className="flex size-16 shrink-0 items-center justify-center rounded-full border bg-background text-3xl active:scale-95 disabled:opacity-30"
          disabled={value <= min}
          onClick={() => set(value - 1)}
          type="button"
        >
          −
        </button>
        <div className="min-w-0 flex-1 text-center">
          <input
            aria-label={unit ?? "Quantidade"}
            autoFocus={autoFocus}
            className="h-16 w-full bg-transparent text-center font-semibold text-5xl tabular-nums outline-none"
            enterKeyHint="done"
            inputMode="decimal"
            onChange={(e) => {
              const t = e.target.value;
              setText(t);
              const n = Number(t.replace(",", "."));
              if (t.trim() !== "" && Number.isFinite(n)) {
                set(n);
              } else if (t.trim() === "") {
                onChange(min);
              }
            }}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === "Enter" && onEnter) {
                e.preventDefault();
                ref.current?.blur();
                onEnter();
              }
            }}
            placeholder={String(min)}
            ref={ref}
            type="text"
            value={text}
          />
          {unit ? (
            <p className="-mt-1 text-muted-foreground text-xs">{unit}</p>
          ) : null}
        </div>
        <button
          aria-label="Mais"
          className="flex size-16 shrink-0 items-center justify-center rounded-full bg-foreground text-3xl text-background active:scale-95"
          onClick={() => set(value + 1)}
          type="button"
        >
          +
        </button>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {QUICK.map((n) => (
          <button
            className="h-10 rounded-xl border bg-card font-medium text-sm tabular-nums active:scale-95"
            key={n}
            onClick={() => set(value + n)}
            type="button"
          >
            +{n}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-emerald-500 transition-[width]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="text-muted-foreground text-xs tabular-nums">
        {done} de {total} itens contados · {pct}%
      </p>
    </div>
  );
}

/** A link that asks once more before doing something that erases. */
export function ConfirmLink({
  label,
  confirm,
  onConfirm,
}: {
  label: string;
  confirm: string;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      className={cn(
        "text-xs underline underline-offset-2",
        asking ? "font-medium text-destructive" : "text-muted-foreground"
      )}
      onBlur={() => setAsking(false)}
      onClick={() => (asking ? onConfirm() : setAsking(true))}
      type="button"
    >
      {asking ? confirm : label}
    </button>
  );
}
