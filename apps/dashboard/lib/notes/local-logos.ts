"use client";

import { useEffect, useState } from "react";

/**
 * Logos shipped with the app (public/logos): trading platform/ticker logos
 * by exchange, and one-color text (wordmark) logos. Stored on a page with
 * the same "logo:" prefix as svgl logos:
 *   trading → logo:/logos/trading/<EXCHANGE>/<TICKER>.svg
 *   text    → logo:mask:<width/height>:/logos/text/<name>.svg (drawn in the
 *             theme's text color, so it works on light and dark)
 */

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export interface TradingLogo {
  /** Ticker */
  t: string;
  /** Exchange folder: XNAS, XNYS, OTCM… */
  x: string;
}
export interface TextLogo {
  /** File name without .svg */
  n: string;
  /** Brand name */
  t: string;
  /** Aspect ratio (width / height) */
  r: number;
}

export const EXCHANGES: Record<string, string> = {
  XNAS: "Nasdaq",
  XNYS: "NYSE",
  OTCM: "OTC",
};

export const localAsset = (path: string) =>
  path.startsWith("/") ? `${BASE}${path}` : path;

export const tradingValue = (l: TradingLogo) =>
  `logo:/logos/trading/${l.x}/${l.t}.svg`;
export const textValue = (l: TextLogo) =>
  `logo:mask:${l.r}:/logos/text/${l.n}.svg`;

const MASK = /^mask:([\d.]+):(.+)$/;
/** A mask logo's ratio and URL, or null. */
export function maskLogo(url: string) {
  const m = MASK.exec(url);
  return m ? { ratio: Number(m[1]), url: localAsset(m[2] ?? "") } : null;
}

const cache = new Map<string, Promise<unknown>>();
function load<T>(path: string): Promise<T[]> {
  let p = cache.get(path);
  if (!p) {
    p = fetch(localAsset(path)).then((r) =>
      r.ok ? r.json() : Promise.reject(new Error(String(r.status)))
    );
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p as Promise<T[]>;
}

export const loadTradingLogos = () =>
  load<TradingLogo>("/logos/trading/index.json");
export const loadTextLogos = () => load<TextLogo>("/logos/text/index.json");

export function useLocalLogos<T>(loader: () => Promise<T[]>) {
  const [list, setList] = useState<T[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    loader()
      .then((l) => alive && setList(l))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [loader]);
  return { list, error };
}
