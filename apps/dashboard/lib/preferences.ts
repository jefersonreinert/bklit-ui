"use client";

import "./storage-guard";
import {
  DEFAULT_CHART_FILL_STYLE,
  resolvePatternPresetId,
  setChartFillStyle,
} from "@bklitui/ui/charts";
import { useEffect, useSyncExternalStore } from "react";
import {
  type ChartFillPrefs,
  DEFAULT_PREFERENCES,
  DEFAULT_RADIUS,
  FONTS,
  type FontOption,
  MAX_RADIUS,
  type Preferences,
} from "./preferences-fonts";
import {
  IMAGE_SIZES,
  type ImageKind,
  type StoredSettings,
} from "./settings-types";

/**
 * The user's name/role, the app typeface and the app icon.
 * Saved on the server (/api/settings, a private Blob store) so it survives
 * reinstalling the Home Screen app, with a localStorage copy for instant
 * loads and offline use. The font is applied through `--app-font`.
 */

const KEY = "casa-brasa-preferences";
const WORDS = /\s+/;
const listeners = new Set<() => void>();
let current: Preferences | null = null;

function read(): Preferences {
  if (current) {
    return current;
  }
  try {
    const raw = localStorage.getItem(KEY);
    current = raw
      ? { ...DEFAULT_PREFERENCES, ...(JSON.parse(raw) as Partial<Preferences>) }
      : DEFAULT_PREFERENCES;
  } catch {
    current = DEFAULT_PREFERENCES;
  }
  return current;
}

/** Current preferences outside React (e.g. for sample data). */
export const getPreferences = () => read();

function apply(next: Preferences) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // storage unavailable — applies for this visit only
  }
  applyFont(current.font);
  applyRadius(current.radius);
  applyChartFill(current.chartFill);
  for (const l of listeners) {
    l();
  }
}

/** Changes preferences on this device only (see savePreferences). */
export function setPreferences(patch: Partial<Preferences>) {
  apply({ ...read(), ...patch });
}

export function usePreferences(): Preferences {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => DEFAULT_PREFERENCES
  );
}

/* ---------------------------- server sync ---------------------------- */

/** "cloud" = saved on the server; "device" = only here (no server store). */
export type SaveResult = "cloud" | "device" | "error";

const API = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/settings/`;

/** Brings a server copy into the local store. */
function adopt(server: StoredSettings) {
  const local = read();
  apply({
    ...local,
    name: server.name,
    role: server.role,
    font: server.font,
    radius: server.radius,
    chartFill: server.chartFill,
    calendarFill: server.calendarFill,
    appName: server.appName,
    tagline: server.tagline,
    icon: server.icon,
    avatar: server.avatar,
    // Local previews belong to the image version they were made from
    iconData: server.icon === local.icon ? local.iconData : undefined,
    avatarData: server.avatar === local.avatar ? local.avatarData : undefined,
    updatedAt: server.updatedAt,
  });
}

async function send(
  url: string,
  init: RequestInit
): Promise<{ result: SaveResult; settings?: StoredSettings }> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json" },
    });
    // Static build (no API) or no Blob store configured
    if (res.status === 404 || res.status === 405 || res.status === 503) {
      return { result: "device" };
    }
    if (!res.ok) {
      return { result: "error" };
    }
    const { settings } = (await res.json()) as { settings: StoredSettings };
    return { result: "cloud", settings };
  } catch {
    return { result: "error" };
  }
}

/** Saves on this device right away, then on the server. */
export async function savePreferences(
  patch: Partial<
    Pick<
      Preferences,
      | "name"
      | "role"
      | "font"
      | "radius"
      | "chartFill"
      | "calendarFill"
      | "appName"
      | "tagline"
    >
  >
): Promise<SaveResult> {
  setPreferences({ ...patch, updatedAt: Date.now() });
  const {
    name,
    role,
    font,
    radius,
    chartFill,
    calendarFill,
    appName,
    tagline,
  } = read();
  const { result, settings } = await send(API, {
    method: "POST",
    body: JSON.stringify({
      name,
      role,
      font,
      radius,
      chartFill,
      calendarFill,
      appName,
      tagline,
    }),
  });
  if (settings) {
    adopt(settings);
  }
  return result;
}

const DATA_KEY = { icon: "iconData", avatar: "avatarData" } as const;

/** Uploads an image (PNG data URLs keyed by size) or, with null, removes it. */
export async function saveImage(
  kind: ImageKind,
  pngs: Record<number, string> | null
): Promise<SaveResult> {
  const body = pngs
    ? Object.fromEntries(
        Object.entries(pngs).map(([size, url]) => [size, url.split(",")[1]])
      )
    : undefined;
  const { result, settings } = await send(`${API}image/${kind}/`, {
    method: pngs ? "POST" : "DELETE",
    body: body ? JSON.stringify(body) : undefined,
  });
  if (settings) {
    adopt(settings);
  }
  if (result !== "error") {
    // Keep a preview so the new image shows immediately (and offline)
    const preview = pngs?.[IMAGE_SIZES[kind][0] ?? 0];
    setPreferences({
      [DATA_KEY[kind]]: preview,
      ...(result === "device"
        ? { [kind]: undefined, updatedAt: Date.now() }
        : {}),
    });
  }
  return result;
}

/** On load: take the server copy when newer, or upload newer local edits. */
async function pull() {
  try {
    const res = await fetch(API, { cache: "no-store" });
    if (!res.ok) {
      return;
    }
    const { available, settings } = (await res.json()) as {
      available: boolean;
      settings: StoredSettings | null;
    };
    const local = read();
    if (settings && settings.updatedAt >= (local.updatedAt ?? 0)) {
      adopt(settings);
    } else if (available && (local.updatedAt || !settings)) {
      // Edits made before the server store existed (or offline) go up now
      await savePreferences({});
    }
  } catch {
    // offline — keep the local copy
  }
}

/** URL of an uploaded image (app icon / profile photo), or null if none. */
export function imageSrc(prefs: Preferences, kind: ImageKind, size?: number) {
  const data = prefs[DATA_KEY[kind]];
  if (data) {
    return data;
  }
  const version = prefs[kind];
  const sized = size ? `size=${size}&` : "";
  return version
    ? `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/brand/${kind}/?${sized}v=${version}`
    : null;
}

export const firstName = (name: string) =>
  name.trim().split(WORDS)[0] || DEFAULT_PREFERENCES.name;

export function initialsOf(name: string) {
  const parts = name.trim().split(WORDS).filter(Boolean);
  const first = parts[0]?.[0] ?? "?";
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

export const googleFontsUrl = (fonts: FontOption[]) =>
  `https://fonts.googleapis.com/css2?${fonts
    .filter((f) => f.google)
    .map((f) => `family=${f.google}`)
    .join("&")}&display=swap`;

/** Loads a Google font once (a stylesheet link with a stable id). */
export function loadFonts(fonts: FontOption[], id: string) {
  if (fonts.every((f) => !f.google) || document.getElementById(id)) {
    return;
  }
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = googleFontsUrl(fonts);
  document.head.append(link);
}

export function applyFont(fontId: string) {
  const font = FONTS.find((f) => f.id === fontId) ?? FONTS[0];
  if (!font) {
    return;
  }
  loadFonts([font], `app-font-${font.id}`);
  const root = document.documentElement.style;
  root.setProperty("--app-font", font.stack);
  // The assistant keeps its serif look with the default font only
  if (font.id === "geist") {
    root.removeProperty("--ai-font");
  } else {
    root.setProperty("--ai-font", font.stack);
  }
}

/**
 * Corner roundness of every component (buttons, cards, inputs…): sets
 * `--app-radius`, which drives `--radius` and the whole radius scale.
 */
export function applyRadius(px: number | undefined) {
  const root = document.documentElement.style;
  if (px === undefined || px === DEFAULT_RADIUS || !Number.isFinite(px)) {
    root.removeProperty("--app-radius");
    return;
  }
  root.setProperty(
    "--app-radius",
    `${Math.min(MAX_RADIUS, Math.max(0, px))}px`
  );
}

/** Fill look of every chart area and bar (@bklitui/ui/charts store). */
export function applyChartFill(prefs: ChartFillPrefs | undefined) {
  if (!prefs) {
    setChartFillStyle(DEFAULT_CHART_FILL_STYLE);
    return;
  }
  const pattern = resolvePatternPresetId(prefs.pattern);
  setChartFillStyle({
    mode: prefs.mode,
    pattern: pattern === "none" ? DEFAULT_CHART_FILL_STYLE.pattern : pattern,
    scale: prefs.scale,
    opacity: prefs.opacity,
    tint: prefs.tint,
  });
}

/** Applies the saved typeface on first load (mounted once in the layout). */
export function PreferencesBoot() {
  const { icon } = usePreferences();
  useEffect(() => {
    applyFont(read().font);
    applyRadius(read().radius);
    applyChartFill(read().chartFill);
    pull();
  }, []);
  // "Adicionar à Tela de Início" reads this link: point it at the newest icon
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>(
      'link[rel="apple-touch-icon"]'
    );
    if (link && icon) {
      link.href = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/brand/icon/?size=180&v=${icon}`;
    }
  }, [icon]);
  return null;
}
