"use client";

import Link from "next/link";
import { useMemo } from "react";
import { groupStats, insights, netSeries } from "@/lib/cot/analytics";
import { cotForSymbol } from "@/lib/cot/instruments";
import {
  type CotReport,
  REPORT_GROUPS,
  REPORT_NAME,
  roleIndex,
} from "@/lib/cot/reports";
import { useCotSeries } from "@/lib/cot/use-cot";
import { Icon } from "@/lib/icons";
import {
  CotStyle,
  fmtDay,
  fmtSigned,
  IndexMeter,
  LongShortBar,
  SentimentPill,
  Sparkline,
  ToneIcon,
} from "./cot-ui";

/**
 * Symbol overview: the COT summary of the market behind this symbol (if
 * any), with a link to its full page (/cot/<key>).
 */
export function SymbolCot({ label, symbol }: { label: string; symbol: string }) {
  const inst = cotForSymbol(symbol, label);
  const { data } = useCotSeries(inst?.key ?? "", 3);
  const view = useMemo(() => {
    if (!(inst && data)) {
      return null;
    }
    const report: CotReport = data.detail.length ? inst.report : "legacy";
    const weeks = report === "legacy" ? data.legacy : data.detail;
    const si = roleIndex(report, "spec");
    const hi = roleIndex(report, "hedge");
    const s = groupStats(weeks, si);
    if (!s) {
      return null;
    }
    const name = REPORT_GROUPS[report][si]?.short ?? "Especuladores";
    return {
      report,
      name,
      s,
      spark: netSeries(weeks.slice(-52), si),
      top: insights(inst, s, name, groupStats(weeks, hi), null).slice(0, 2),
    };
  }, [inst, data]);
  if (!(inst && view)) {
    return null;
  }
  const { s } = view;
  return (
    <section className="cot-viz rounded-2xl border bg-card p-4">
      <CotStyle />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-lg">Posicionamento COT</h3>
          <p className="text-muted-foreground text-xs">
            {inst.name} · {REPORT_NAME[view.report]} · {fmtDay(s.date)}
          </p>
        </div>
        <SentimentPill s={s.sentiment} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[11px] text-muted-foreground">{view.name} · líquido</p>
              <p className="font-semibold text-2xl tabular-nums">{fmtSigned(s.net)}</p>
            </div>
            <p className="text-muted-foreground text-xs tabular-nums">
              {fmtSigned(s.chg1)} na semana
            </p>
          </div>
          <Sparkline className="h-10 w-full text-foreground" values={view.spark} />
          <LongShortBar g={s} />
          <div>
            <p className="mb-1 text-[11px] text-muted-foreground">Índice COT (3 anos)</p>
            <IndexMeter value={s.idx156} />
          </div>
        </div>
        <ul className="flex flex-col gap-3">
          {view.top.map((r) => (
            <li className="flex gap-2.5" key={r.title}>
              <ToneIcon tone={r.tone} />
              <div>
                <p className="font-medium text-sm">{r.title}</p>
                <p className="text-muted-foreground text-xs">{r.text}</p>
              </div>
            </li>
          ))}
          <li className="mt-auto">
            <Link
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted"
              href={`/cot/${inst.key}/`}
            >
              Análise COT completa
              <Icon className="size-4" name="IconChevronRightSmall" />
            </Link>
          </li>
        </ul>
      </div>
    </section>
  );
}
