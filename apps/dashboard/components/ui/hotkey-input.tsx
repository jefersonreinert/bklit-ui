"use client";

import { type KeyboardEvent, useState } from "react";
import { browserNote, comboFromEvent, comboParts } from "@/lib/hotkeys";
import type { Combo } from "@/lib/hotkeys-core";
import { cn } from "@/lib/utils";

/** A key combination drawn as keycaps: Ctrl + Shift + K. */
export function Kbd({
  combo,
  className,
}: {
  combo: Combo;
  className?: string;
}) {
  const parts = comboParts(combo);
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {parts.map((p, i) => (
        <span className="inline-flex items-center gap-1" key={p}>
          {i > 0 ? (
            <span className="text-[10px] text-muted-foreground">+</span>
          ) : null}
          <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-b-2 bg-background px-1.5 font-medium font-sans text-[11px] text-foreground">
            {p}
          </kbd>
        </span>
      ))}
    </span>
  );
}

/**
 * Records a key combination: click, press the keys. Esc cancels,
 * Backspace (alone) clears. `check` returns why a combination can't be
 * used (shown, and the value is not changed).
 */
export function HotkeyInput({
  value,
  onChange,
  check,
  placeholder = "Definir atalho",
  className,
  id,
}: {
  value?: Combo;
  onChange: (combo: Combo | undefined) => void;
  check?: (combo: Combo) => string | null;
  placeholder?: string;
  className?: string;
  id?: string;
}) {
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const note = value ? browserNote(value) : null;

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const plain = !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey);
    if (plain && e.key === "Escape") {
      setRecording(false);
      setProblem(null);
      return;
    }
    if (plain && e.key === "Backspace") {
      onChange(undefined);
      setRecording(false);
      setProblem(null);
      return;
    }
    const combo = comboFromEvent(e.nativeEvent);
    if (!combo) {
      return; // only a modifier so far
    }
    const why = check?.(combo) ?? null;
    if (why) {
      setProblem(`${combo.replaceAll("+", " + ")}: ${why}`);
      return;
    }
    setProblem(null);
    setRecording(false);
    onChange(combo);
  };

  let face = <span className="text-muted-foreground">{placeholder}</span>;
  if (recording) {
    face = (
      <span className="animate-pulse text-muted-foreground">
        Pressione as teclas…
      </span>
    );
  } else if (value) {
    face = <Kbd combo={value} />;
  }

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-center gap-1.5">
        <button
          aria-label={
            value ? `Atalho ${value}. Clique para trocar` : placeholder
          }
          className={cn(
            "flex h-9 min-w-36 items-center gap-2 rounded-lg border border-dashed px-2.5 text-left text-sm outline-none transition-colors hover:border-foreground/40",
            recording && "border-brand border-solid ring-2 ring-brand/20"
          )}
          id={id}
          onBlur={() => setRecording(false)}
          onClick={() => {
            setRecording(true);
            setProblem(null);
          }}
          onKeyDown={onKeyDown}
          type="button"
        >
          {face}
        </button>
        {value && !recording ? (
          <button
            className="rounded-md px-1.5 py-1 text-muted-foreground text-xs hover:text-foreground"
            onClick={() => onChange(undefined)}
            type="button"
          >
            Limpar
          </button>
        ) : null}
      </div>
      {recording ? (
        <p className="text-muted-foreground text-xs">
          Esc cancela · ⌫ apaga o atalho
        </p>
      ) : null}
      {problem ? <p className="text-destructive text-xs">{problem}</p> : null}
      {note && !problem ? (
        <p className="text-muted-foreground text-xs">{note}</p>
      ) : null}
    </div>
  );
}
