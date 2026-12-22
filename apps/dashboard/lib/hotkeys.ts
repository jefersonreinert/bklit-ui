"use client";

import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";
import {
  actionById,
  BROWSER_WARN,
  type Combo,
  customActionId,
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

/** Inside a dialog, sheet or terminal (the chart behind must not react). */
function inOverlay(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(el?.closest?.("[role=dialog], [role=menu], .xterm"));
}

/** Plain keys never fire while typing; Ctrl/Alt ones only if allowed. */
function blocked(
  b: { inFields?: boolean; inDialogs?: boolean },
  target: EventTarget | null,
  hasMod: boolean
) {
  if (typing(target) && !(b.inFields && hasMod)) {
    return true;
  }
  return b.inDialogs === false && inOverlay(target);
}

export interface HotkeyBinding {
  combos: Combo[];
  run: (e: KeyboardEvent) => void;
  /** Also while typing in a field (e.g. Ctrl+S). */
  inFields?: boolean;
  /** Also while a dialog or sheet has the focus. */
  inDialogs?: boolean;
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
        if (!b.combos.includes(combo) || blocked(b, e.target, hasMod)) {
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

/* ------------------------------- created -------------------------------- */

export interface CustomHotkey {
  id: string;
  scope: string;
  kind: string;
  value: string;
  label: string;
  combo: Combo;
}

/** Shortcuts the team created (Configurações / Gráficos). */
export function useCustomHotkeys(scope?: string): CustomHotkey[] {
  const rows = usePosQuery(api.hotkeys.listCustom, {}) as
    | CustomHotkey[]
    | null
    | undefined;
  return (rows ?? []).filter((r) => !scope || r.scope === scope);
}

/** Taken entries of created shortcuts (for conflict checks). */
export const customTaken = (rows: CustomHotkey[]): Taken[] =>
  rows.map((r) => ({
    combo: r.combo,
    label: r.label,
    id: customActionId(r.id),
  }));

/**
 * Every built-in command of a scope on its current keys, plus the created
 * shortcuts. Commands without a handler here are skipped. Off while a
 * dialog or sheet has the focus, except commands listed in `everywhere`.
 */
export function useScopeHotkeys(
  scope: string,
  handlers: Record<string, (() => void) | undefined>,
  opts: {
    custom?: (h: CustomHotkey) => void;
    inFields?: string[];
    everywhere?: string[];
  } = {}
) {
  const overrides = useHotkeyOverrides();
  const custom = useCustomHotkeys(scope);
  const bindings: HotkeyBinding[] = [];
  for (const a of HOTKEY_ACTIONS) {
    const run = handlers[a.id];
    if (a.scope !== scope || !run) {
      continue;
    }
    bindings.push({
      combos: combosOf(a.id, overrides),
      run: () => run(),
      inFields: opts.inFields?.includes(a.id),
      inDialogs: opts.everywhere?.includes(a.id) ?? false,
    });
  }
  const onCustom = opts.custom;
  if (onCustom) {
    for (const h of custom) {
      bindings.push({
        combos: [h.combo],
        run: () => onCustom(h),
        inDialogs: false,
      });
    }
  }
  useHotkeys(bindings);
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
