"use client";

import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";
import {
  actionById,
  BROWSER_WARN,
  type Combo,
  HOTKEY_ACTIONS,
  reservedReason,
} from "@/lib/hotkeys-core";
import { usePosQuery } from "@/lib/pos/store";

const CODE_KEY: Record<string, string> = {
  Space: "Space",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  NumpadAdd: "=",
  NumpadSubtract: "-",
  NumpadEnter: "Enter",
};
const NAMED = new Set([
  "Enter",
  "Tab",
  "Escape",
  "Delete",
  "Backspace",
  "Insert",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
]);
const LETTER = /^Key([A-Z])$/;
const DIGIT = /^(?:Digit|Numpad)([0-9])$/;
const FKEY = /^F(?:[1-9]|1[0-2])$/;

/** The key of an event, layout-independent for letters and digits. */
function keyOf(e: KeyboardEvent): string | null {
  const letter = LETTER.exec(e.code);
  if (letter?.[1]) {
    return letter[1];
  }
  const digit = DIGIT.exec(e.code);
  if (digit?.[1]) {
    return digit[1];
  }
  if (FKEY.test(e.key)) {
    return e.key;
  }
  if (NAMED.has(e.key)) {
    return e.key;
  }
  return CODE_KEY[e.code] ?? null;
}

/** "Ctrl+Shift+K" for a key press, or null for a lone modifier. */
export function comboFromEvent(e: KeyboardEvent): Combo | null {
  const key = keyOf(e);
  if (!key) {
    return null;
  }
  const mods = [
    e.ctrlKey || e.metaKey ? "Ctrl" : null,
    e.altKey ? "Alt" : null,
    e.shiftKey ? "Shift" : null,
  ].filter(Boolean);
  return [...mods, key].join("+");
}

const SHOW: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
  Delete: "Del",
  Backspace: "⌫",
  Enter: "Enter",
  Space: "Espaço",
  PageUp: "PgUp",
  PageDown: "PgDn",
};

/** Keys to draw as chips: "Ctrl+ArrowUp" → ["Ctrl", "↑"]. */
export function comboParts(combo: Combo): string[] {
  const parts = combo.split("+");
  return parts.map((p) => SHOW[p] ?? p);
}

/** Typing in a field: single keys must not trigger shortcuts there. */
function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(
    el?.closest?.(
      "input, textarea, select, [contenteditable=''], [contenteditable='true']"
    )
  );
}

export interface HotkeyBinding {
  combos: Combo[];
  run: (e: KeyboardEvent) => void;
  /** Also while typing in a field (e.g. Ctrl+S). */
  inFields?: boolean;
}

/** Listens for the given combinations while the component is shown. */
export function useHotkeys(bindings: HotkeyBinding[]) {
  const ref = useRef(bindings);
  ref.current = bindings;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) {
        return;
      }
      const combo = comboFromEvent(e);
      if (!combo) {
        return;
      }
      const hasMod = combo.includes("+");
      for (const b of ref.current) {
        if (!b.combos.includes(combo)) {
          continue;
        }
        // Plain keys never fire while typing; Ctrl/Alt ones only if allowed
        if (typing(e.target) && !(b.inFields && hasMod)) {
          continue;
        }
        e.preventDefault();
        b.run(e);
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/* ------------------------------ built-ins ------------------------------- */

/** Changed keys of the built-in commands (from Configurações). */
export function useHotkeyOverrides(): Record<string, Combo[]> {
  const rows = usePosQuery(api.hotkeys.list, {}) as
    | { action: string; combos: Combo[] }[]
    | null
    | undefined;
  const map: Record<string, Combo[]> = {};
  for (const r of rows ?? []) {
    map[r.action] = r.combos;
  }
  return map;
}

/** The keys a built-in command answers to now. */
export function combosOf(
  actionId: string,
  overrides: Record<string, Combo[]>
): Combo[] {
  return overrides[actionId] ?? actionById(actionId)?.defaults ?? [];
}

/** Runs a built-in command on its (possibly changed) keys. */
export function useHotkeyAction(
  actionId: string,
  run: (e: KeyboardEvent) => void,
  opts: { inFields?: boolean } = {}
) {
  const overrides = useHotkeyOverrides();
  useHotkeys([
    { combos: combosOf(actionId, overrides), run, inFields: opts.inFields },
  ]);
}

/* ------------------------------ conflicts ------------------------------- */

export interface Taken {
  combo: Combo;
  /** What already uses it. */
  label: string;
  /** Its id (to skip itself when editing). */
  id: string;
}

/** What uses a scope's keys: built-ins (with changes) plus any extra. */
export function takenIn(
  scope: string,
  overrides: Record<string, Combo[]>,
  extra: Taken[] = []
): Taken[] {
  const builtIn = HOTKEY_ACTIONS.filter((a) => a.scope === scope).flatMap((a) =>
    combosOf(a.id, overrides).map((combo) => ({
      combo,
      label: a.label,
      id: a.id,
    }))
  );
  return [...builtIn, ...extra];
}

/** Why a combination can't be used here (null if free). */
export function conflictOf(
  combo: Combo,
  taken: Taken[],
  selfId: string,
  allowed: Combo[] = []
): string | null {
  if (!allowed.includes(combo)) {
    const reserved = reservedReason(combo);
    if (reserved) {
      return `Reservado pelo app: ${reserved}.`;
    }
  }
  const other = taken.find((t) => t.combo === combo && t.id !== selfId);
  return other ? `Já usado por “${other.label}”.` : null;
}

/** A note for keys the web browser handles first. */
export function browserNote(combo: Combo): string | null {
  const w = BROWSER_WARN[combo];
  return w ? `No navegador web ${w}; no app desktop funciona.` : null;
}
