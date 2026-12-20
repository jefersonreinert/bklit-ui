"use client";

import { useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/use-connectors";
import type { CotReport, CotWeek } from "./reports";

export interface CotBoard {
  markets: { key: string; weeks: CotWeek[] }[];
  source: "plataforma" | "cftc";
  stale: boolean;
}

export interface CotSeries {
  key: string;
  report: CotReport;
  legacy: CotWeek[];
  detail: CotWeek[];
  source: "plataforma" | "cftc";
  stale: boolean;
}

interface State<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

const memo = new Map<string, { at: number; data: unknown }>();
const TTL = 15 * 60 * 1000;

function useCotFetch<T>(query: string): State<T> {
  const hit = memo.get(query);
  const [state, setState] = useState<State<T>>({
    data: (hit?.data as T) ?? null,
    error: null,
    loading: !hit,
  });
  useEffect(() => {
    const cached = memo.get(query);
    if (cached) {
      setState({ data: cached.data as T, error: null, loading: false });
      if (Date.now() - cached.at < TTL) {
        return;
      }
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fetch(`${BASE_PATH}/api/markets/cot/?${query}`, { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json()) as T & { error?: string };
        if (!res.ok) {
          throw new Error(body.error ?? `erro ${res.status}`);
        }
        memo.set(query, { at: Date.now(), data: body });
        if (alive) {
          setState({ data: body, error: null, loading: false });
        }
      })
      .catch((e: unknown) => {
        if (alive) {
          setState((s) => ({
            data: s.data,
            error: e instanceof Error ? e.message : "falhou",
            loading: false,
          }));
        }
      });
    return () => {
      alive = false;
    };
  }, [query]);
  return state;
}

/** Every market, legacy report, 3 years. */
export const useCotBoard = () => useCotFetch<CotBoard>("");

/** One market: legacy + detailed report. */
export const useCotSeries = (key: string, years: number) =>
  useCotFetch<CotSeries>(`key=${encodeURIComponent(key)}&years=${years}`);
