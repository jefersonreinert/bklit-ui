"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ResearchEvent, StockReport } from "@/lib/server/stock-research";

/**
 * Client of /api/markets/ai: runs Claude's web research for one asset,
 * shows each search as it happens (NDJSON stream) and keeps the last report
 * per symbol on the device for 30 minutes.
 */

const API = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api`;
const STORE = "ai-research:";
const KEEP_MS = 30 * 60_000;

export interface Research {
  report: StockReport;
  searches: number;
  at: number;
}

function readSaved(symbol: string): Research | null {
  try {
    const raw = localStorage.getItem(STORE + symbol);
    const r = raw ? (JSON.parse(raw) as Research) : null;
    return r && Date.now() - r.at < KEEP_MS ? r : null;
  } catch {
    return null;
  }
}

/** Calls `onEvent` for each JSON line of an NDJSON stream. */
async function readLines(
  body: ReadableStream<Uint8Array>,
  onEvent: (e: ResearchEvent) => void
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const flush = (all: boolean) => {
    const lines = buf.split("\n");
    buf = all ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      try {
        onEvent(JSON.parse(line) as ResearchEvent);
      } catch {
        // malformed line: skip it
      }
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) {
      flush(true);
      return;
    }
    buf += decoder.decode(value, { stream: true });
    flush(false);
  }
}

export function useResearch(
  symbol: string,
  name: string,
  price: number | null
) {
  const [data, setData] = useState<Research | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    setData(readSaved(symbol));
    setSteps([]);
    setError(null);
    return () => abort.current?.abort();
  }, [symbol]);

  const handle = useCallback(
    (e: ResearchEvent) => {
      if (e.type === "step") {
        setSteps((s) => [...s, e.text]);
      } else if (e.type === "report") {
        const r = { report: e.report, searches: e.searches, at: e.at };
        setData(r);
        try {
          localStorage.setItem(STORE + symbol, JSON.stringify(r));
        } catch {
          // storage full: memory only
        }
      } else {
        setError(e.message);
      }
    },
    [symbol]
  );

  const run = useCallback(
    async (refresh = false) => {
      abort.current?.abort();
      const ctrl = new AbortController();
      abort.current = ctrl;
      setRunning(true);
      setSteps([]);
      setError(null);
      try {
        const q = new URLSearchParams({ symbol, name });
        if (price) {
          q.set("price", String(price));
        }
        if (refresh) {
          q.set("refresh", "1");
        }
        const res = await fetch(`${API}/markets/ai/?${q}`, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (res.status === 401) {
          setError("Entre no app para usar a pesquisa com IA.");
          return;
        }
        if (!(res.ok && res.body)) {
          setError("A pesquisa não respondeu. Tente de novo.");
          return;
        }
        await readLines(res.body, handle);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          setError("Sem conexão com a pesquisa.");
        }
      } finally {
        if (abort.current === ctrl) {
          setRunning(false);
        }
      }
    },
    [symbol, name, price, handle]
  );

  return { data, steps, running, error, run };
}
