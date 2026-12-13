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
}

const KEY = "cb:layout";
const DEFAULTS: LayoutPrefs = {
  sidebarCollapsed: false,
  notesExplorer: true,
  notesPanel: true,
  notesWide: false,
};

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

export function setLayoutPref<K extends keyof LayoutPrefs>(
  key: K,
  value: LayoutPrefs[K]
) {
  cache = { ...read(), [key]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // storage full / private mode: kept for this session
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
