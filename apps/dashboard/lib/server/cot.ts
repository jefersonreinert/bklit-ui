import "server-only";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { COT_INSTRUMENTS, type CotInstrument } from "@/lib/cot/instruments";
import {
  type CotReport,
  type CotWeek,
  expectedLatest,
  fetchCftc,
} from "@/lib/cot/reports";

/**
 * Commitments of Traders for the app: the copy kept on the platform
 * (convex/cot.ts, filled by the "cot sync" cron) when it has the newest
 * report, else straight from the CFTC (kept 3 h in memory). If the CFTC is
 * down, the platform copy is served even if a week old (stale: true).
 */

export type CotSource = "plataforma" | "cftc";

const TTL = 3 * 60 * 60 * 1000;
const memo = new Map<string, { at: number; data: Promise<unknown> }>();

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < TTL) {
    return hit.data as Promise<T>;
  }
  const data = load();
  memo.set(key, { at: Date.now(), data });
  data.catch(() => memo.delete(key));
  return data;
}

let convexDownUntil = 0;

/**
 * Reads the platform copy, giving up after 3 s; a failure (function not
 * deployed yet, Convex unreachable) skips it for 10 minutes.
 */
async function fromPlatform<T>(
  read: (c: ConvexHttpClient) => Promise<T>
): Promise<T | null> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url || Date.now() < convexDownUntil) {
    return null;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(new ConvexHttpClient(url)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), 3000);
      }),
    ]);
  } catch {
    convexDownUntil = Date.now() + 10 * 60 * 1000;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const fresh = (weeks: CotWeek[] | undefined) =>
  (weeks?.at(-1)?.t ?? 0) >= expectedLatest();

const today = () => new Date().toISOString().slice(0, 10);

export interface BoardData {
  markets: { key: string; weeks: CotWeek[] }[];
  source: CotSource;
  stale: boolean;
}

export async function cotBoard(): Promise<BoardData> {
  const fromYear = new Date().getUTCFullYear() - 3;
  const stored = await fromPlatform((c) => c.query(api.cot.board, { fromYear }));
  if (stored && stored.markets.every((m) => fresh(m.weeks))) {
    return { markets: stored.markets, source: "plataforma", stale: false };
  }
  try {
    const data = await cached(`board|${fromYear}`, () =>
      fetchCftc(
        "legacy",
        COT_INSTRUMENTS.map((i) => i.code),
        `${fromYear}-01-01`,
        today()
      )
    );
    return {
      markets: COT_INSTRUMENTS.map((i) => ({
        key: i.key,
        weeks: data.get(i.code) ?? [],
      })),
      source: "cftc",
      stale: false,
    };
  } catch (e) {
    if (stored?.markets.some((m) => m.weeks.length)) {
      return { markets: stored.markets, source: "plataforma", stale: true };
    }
    throw e;
  }
}

export interface SeriesData {
  key: string;
  report: CotReport;
  legacy: CotWeek[];
  detail: CotWeek[];
  source: CotSource;
  stale: boolean;
}

export async function cotSeries(
  inst: CotInstrument,
  years: number
): Promise<SeriesData> {
  const fromYear = new Date().getUTCFullYear() - years;
  const stored = await fromPlatform((c) =>
    c.query(api.cot.series, { key: inst.key, fromYear })
  );
  const enough = (w: CotWeek[] | undefined) =>
    (w?.[0]?.t ?? Number.POSITIVE_INFINITY) <= Date.UTC(fromYear, 0, 15);
  const base = { key: inst.key, report: inst.report };
  if (
    stored &&
    fresh(stored.legacy) &&
    fresh(stored.detail) &&
    enough(stored.legacy)
  ) {
    return { ...base, legacy: stored.legacy, detail: stored.detail, source: "plataforma", stale: false };
  }
  try {
    const load = (r: CotReport) =>
      cached(`${inst.key}|${r}|${fromYear}`, () =>
        fetchCftc(r, [inst.code], `${fromYear}-01-01`, today())
      ).then((m) => m.get(inst.code) ?? []);
    const [legacy, detail] = await Promise.all([
      load("legacy"),
      // the detailed report is a bonus: the page works with legacy alone
      load(inst.report).catch(() => stored?.detail ?? []),
    ]);
    return { ...base, legacy, detail, source: "cftc", stale: false };
  } catch (e) {
    if (stored?.legacy.length) {
      return { ...base, legacy: stored.legacy, detail: stored.detail, source: "plataforma", stale: true };
    }
    throw e;
  }
}
