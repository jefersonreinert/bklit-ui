import type { Agent } from "./types";

/**
 * What a set of agents is expected to cost, from their own settings: runs
 * per month from the schedule (cron), the spending cap from maxBudgetUsd.
 * These are projections, not measured usage: agents run on the user's own
 * server with the generated code.
 */

/** One cron field ("*", "5", "1,15", "9-17", "*\/10") → allowed values. */
function field(expr: string, min: number, max: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of expr.split(",")) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part.trim());
    if (!m) {
      return null;
    }
    const step = m[2] ? Number(m[2]) : 1;
    let lo = min;
    let hi = max;
    if (m[1] !== "*") {
      const [a, b] = (m[1] as string).split("-").map(Number);
      lo = a as number;
      hi = b ?? (m[2] ? max : (a as number));
    }
    if (lo < min || hi > max || lo > hi || step < 1) {
      return null;
    }
    for (let v = lo; v <= hi; v += step) {
      out.add(v);
    }
  }
  return out;
}

export interface CronPlan {
  /** Runs in the next 30 days */
  perMonth: number;
  next: Date | null;
  /** Runs on each of the next 30 days (index 0 = today) */
  byDay: number[];
}

/** Runs of a 5-field cron in the next 30 days, and the next one. */
export function cronPlan(cron: string, from = new Date()): CronPlan | null {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) {
    return null;
  }
  const [mi, h, dom, mon, dow] = parts as [string, string, string, string, string];
  const sets = [
    field(mi, 0, 59),
    field(h, 0, 23),
    field(dom, 1, 31),
    field(mon, 1, 12),
    field(dow.replace(/7/g, "0"), 0, 6),
  ];
  if (sets.some((s) => s === null)) {
    return null;
  }
  const [M, H, D, Mo, W] = sets as Set<number>[];
  const domAny = dom === "*";
  const dowAny = dow === "*";
  let count = 0;
  let next: Date | null = null;
  const byDay = new Array<number>(31).fill(0);
  let dayIndex = 0;
  const start = new Date(from);
  start.setSeconds(0, 0);
  start.setMinutes(start.getMinutes() + 1);
  const t = new Date(start);
  const end = start.getTime() + 30 * 24 * 3600 * 1000;
  // Walk days, then the matching hours and minutes (fast enough)
  t.setHours(0, 0, 0, 0);
  while (t.getTime() < end) {
    const dayOk =
      Mo?.has(t.getMonth() + 1) &&
      (domAny && dowAny
        ? true
        : domAny
          ? W?.has(t.getDay())
          : dowAny
            ? D?.has(t.getDate())
            : D?.has(t.getDate()) || W?.has(t.getDay()));
    if (dayOk) {
      for (const hh of [...(H as Set<number>)].sort((a, b) => a - b)) {
        for (const mm of [...(M as Set<number>)].sort((a, b) => a - b)) {
          const at = new Date(t);
          at.setHours(hh, mm, 0, 0);
          const ms = at.getTime();
          if (ms >= start.getTime() && ms < end) {
            count++;
            byDay[dayIndex] = (byDay[dayIndex] ?? 0) + 1;
            if (!next) {
              next = at;
            }
          }
        }
      }
    }
    t.setDate(t.getDate() + 1);
    dayIndex++;
  }
  return { perMonth: count, next, byDay };
}

export interface AgentProjection {
  agent: Agent;
  /** Scheduled runs in 30 days (0 for manual / webhook) */
  runs: number;
  next: Date | null;
  byDay: number[];
  /** runs × maxBudgetUsd; null when there's no cap */
  capUsd: number | null;
  validCron: boolean;
}

export function project(agent: Agent): AgentProjection {
  if (agent.trigger.type !== "schedule" || !agent.enabled) {
    return { agent, runs: 0, next: null, byDay: [], capUsd: agent.maxBudgetUsd === null ? null : 0, validCron: true };
  }
  const plan = cronPlan(agent.trigger.cron);
  const runs = plan?.perMonth ?? 0;
  return {
    agent,
    runs,
    next: plan?.next ?? null,
    byDay: plan?.byDay ?? [],
    capUsd: agent.maxBudgetUsd === null ? null : runs * agent.maxBudgetUsd,
    validCron: plan !== null,
  };
}

export const usd = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "USD", maximumFractionDigits: v < 10 ? 2 : 0 });
