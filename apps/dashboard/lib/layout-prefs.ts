"use client";

import { useSyncExternalStore } from "react";

/**
 * Desktop layout choices kept on this device: the app menu collapsed to an
 * icon rail, and the Notes explorer / connections panel / full width.
 */

export interface LayoutPrefs {
  sidebarCollapsed: boolean;
  notesExplorer: boolean;
  notesPanel: boolean;
  notesWide: boolean;
  /** Widths (px) the user dragged the Notes list and connections panel to */
  notesListWidth: number;
  notesPanelWidth: number;
}

const KEY = "cb:layout";
const DEFAULTS: LayoutPrefs = {
  sidebarCollapsed: false,
  notesExplorer: true,
  notesPanel: true,
  notesWide: false,
  notesListWidth: 272,
  notesPanelWidth: 300,
};

export const LAYOUT_DEFAULTS = DEFAULTS;

let cache: LayoutPrefs | null = null;
const listeners = new Set<() => void>();

function read(): LayoutPrefs {
  if (cache) {
    return cache;
  }
  try {
    cache = {
      ...DEFAULTS,
      ...(JSON.parse(
        localStorage.getItem(KEY) ?? "{}"
      ) as Partial<LayoutPrefs>),
    };
  } catch {
    cache = DEFAULTS;
  }
  return cache;
}

/** `save: false` = only on screen (while dragging); saved on release */
export function setLayoutPref<K extends keyof LayoutPrefs>(
  key: K,
  value: LayoutPrefs[K],
  save = true
) {
  cache = { ...read(), [key]: value };
  if (save) {
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      // storage full / private mode: kept for this session
    }
  }
  for (const l of listeners) {
    l();
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useLayoutPrefs(): LayoutPrefs {
  return useSyncExternalStore(subscribe, read, () => DEFAULTS);
}
