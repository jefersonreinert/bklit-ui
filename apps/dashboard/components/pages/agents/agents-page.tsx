"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { PERMISSION_MODES, TOOL_GROUPS } from "@/lib/agents/catalog";
import { deleteAgent, duplicateAgent, saveAgent, useAgents } from "@/lib/agents/store";
import type { Agent } from "@/lib/agents/types";
import { type AgentProjection, project, usd } from "@/lib/agents/usage";
import { AI_MODELS } from "@/lib/ai-models";
import { Icon, type IconName } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { AgentCreateDialog } from "./agent-create-dialog";
import { AgentAvatar, AgentEditor } from "./agent-editor";

/**
 * Agents: a full-width board of agent cards (status, trigger, model, next
 * run), a consumption dashboard projected from each agent's schedule and
 * spending cap, a two-step creation dialog and the full editor.
 */

const TRIGGER: Record<Agent["trigger"]["type"], { label: string; icon: IconName }> = {
  manual: { label: "Manual", icon: "IconPlay" },
  schedule: { label: "Agendado", icon: "IconCalendarClock" },
  webhook: { label: "Webhook", icon: "IconLightning" },
};

const MODEL_TONE = ["bg-foreground", "bg-foreground/55", "bg-foreground/25", "bg-amber-500", "bg-sky-500"];

const modelName = (id: string) =>
  AI_MODELS.find((m) => m.id === id)?.name.replace("Claude ", "") ?? id;

const when = (d: Date | null) =>
  d
    ? d.toLocaleString("pt-BR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

const ago = (ms: number) => {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.round(h / 24)} d`;
};

type Tab = "agents" | "usage";
type Filter = "all" | "on" | "off" | "schedule";

export function AgentsPage() {
  const agents = useAgents();
  const [tab, setTab] = useState<Tab>("agents");
  const [editing, setEditing] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const projections = useMemo(() => agents.map(project), [agents]);
  const selected = agents.find((a) => a.id === editing) ?? null;

  if (selected) {
    return (
      <div className="-m-4 md:-m-6">
        <AgentEditor
          agent={selected}
          key={selected.id}
          onBack={() => setEditing(null)}
          onSelect={(id) => setEditing(id)}
        />
      </div>
    );
  }

  const active = agents.filter((a) => a.enabled).length;
  const scheduled = projections.filter((p) => p.agent.enabled && p.agent.trigger.type === "schedule");
  const runs = scheduled.reduce((n, p) => n + p.runs, 0);
  const capped = projections.filter((p) => p.capUsd !== null);
  const cap = capped.reduce((n, p) => n + (p.capUsd ?? 0), 0);
  const uncapped = scheduled.filter((p) => p.capUsd === null).length;
  const next = scheduled
    .filter((p) => p.next)
    .sort((a, b) => (a.next?.getTime() ?? 0) - (b.next?.getTime() ?? 0))[0];

  const q = query.trim().toLowerCase();
  const shown = projections
    .filter(
      (p) =>
        (!q || `${p.agent.name} ${p.agent.description} ${p.agent.prompt}`.toLowerCase().includes(q)) &&
        (filter === "all" ||
          (filter === "on" && p.agent.enabled) ||
          (filter === "off" && !p.agent.enabled) ||
          (filter === "schedule" && p.agent.trigger.type === "schedule"))
    )
    .sort((a, b) => b.agent.updatedAt - a.agent.updatedAt);

  return (
    <div className="flex w-full flex-col gap-6 pb-10">
      {/* Hero */}
      <div className="relative overflow-hidden rounded-3xl border bg-card p-6 md:p-8">
        <div className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-foreground/[0.04]" />
        <div className="pointer-events-none absolute -bottom-32 right-40 size-56 rounded-full bg-foreground/[0.03]" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <span className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-foreground text-background">
              <Icon className="size-6" name="IconAgents" />
            </span>
            <h1 className="font-semibold text-2xl tracking-tight md:text-3xl">Agentes</h1>
            <p className="mt-1 text-muted-foreground text-sm">
              Agentes automáticos com tarefa, ferramentas, permissões, servidores MCP, subagentes e gatilho. Cada um
              vira as opções do <code className="text-foreground">query()</code> do Claude Agent SDK, prontas para
              rodar no seu servidor.
            </p>
          </div>
          <Button className="rounded-full" onClick={() => setCreating(true)} size="lg">
            <Icon className="size-4" name="IconPlusSmall" />
            Novo agente
          </Button>
        </div>
        <div className="relative mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi icon="IconAgents" label="Agentes" sub={`${active} ativos`} value={String(agents.length)} />
          <Kpi icon="IconCalendarClock" label="Execuções agendadas" sub="próximos 30 dias" value={runs.toLocaleString("pt-BR")} />
          <Kpi
            icon="IconChart1"
            label="Teto de gasto / mês"
            sub={uncapped ? `${uncapped} agendado${uncapped > 1 ? "s" : ""} sem limite` : "todos com limite"}
            tone={uncapped ? "warn" : undefined}
            value={usd(cap)}
          />
          <Kpi
            icon="IconClock"
            label="Próxima execução"
            sub={next ? next.agent.name : "nenhuma agendada"}
            value={next?.next ? next.next.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "—"}
          />
        </div>
      </div>

      {/* Tabs + tools */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl border bg-card p-1">
          {(
            [
              ["agents", "Agentes", "IconAgents"],
              ["usage", "Consumo", "IconChart1"],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] transition-colors",
                tab === id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
              )}
              key={id}
              onClick={() => setTab(id)}
              type="button"
            >
              <Icon className="size-4" name={icon} />
              {label}
            </button>
          ))}
        </div>
        {tab === "agents" && agents.length > 0 ? (
          <>
            <label className="flex h-9 min-w-52 flex-1 items-center gap-2 rounded-xl border bg-card px-3 focus-within:ring-2 focus-within:ring-ring sm:max-w-xs">
              <Icon className="size-4 text-muted-foreground" name="IconMagnifyingGlass" />
              <input
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar agente…"
                value={query}
              />
            </label>
            <div className="flex gap-1 rounded-xl border bg-card p-1">
              {(
                [
                  ["all", "Todos"],
                  ["on", "Ativos"],
                  ["off", "Pausados"],
                  ["schedule", "Agendados"],
                ] as const
              ).map(([id, label]) => (
                <button
                  className={cn(
                    "rounded-lg px-3 py-1 text-[13px] transition-colors",
                    filter === id ? "bg-foreground/[0.1] font-medium text-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                  key={id}
                  onClick={() => setFilter(id)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        ) : null}
      </div>

      {tab === "agents" ? (
        agents.length === 0 ? (
          <Empty onCreate={() => setCreating(true)} />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4">
            <button
              className="flex min-h-52 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-foreground/[0.02] hover:text-foreground"
              onClick={() => setCreating(true)}
              type="button"
            >
              <span className="flex size-11 items-center justify-center rounded-2xl bg-foreground/[0.06]">
                <Icon className="size-5" name="IconPlusSmall" />
              </span>
              <span className="font-medium text-sm">Criar agente</span>
              <span className="text-xs">A partir de um modelo ou do zero</span>
            </button>
            {shown.map((p) => (
              <AgentCard key={p.agent.id} onOpen={() => setEditing(p.agent.id)} p={p} />
            ))}
          </div>
        )
      ) : (
        <UsageDashboard agents={agents} projections={projections} />
      )}

      <AgentCreateDialog
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          setEditing(id);
        }}
        open={creating}
      />
    </div>
  );
}

function Kpi({
  icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: IconName;
  label: string;
  value: string;
  sub: string;
  tone?: "warn";
}) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border bg-background/50 p-4">
      <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
        <Icon className="size-3.5" name={icon} />
        {label}
      </span>
      <span className="truncate font-semibold text-2xl tabular-nums tracking-tight">{value}</span>
      <span className={cn("truncate text-[11px]", tone === "warn" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>
        {sub}
      </span>
    </div>
  );
}

function AgentCard({ p, onOpen }: { p: AgentProjection; onOpen: () => void }) {
  const a = p.agent;
  const [armed, setArmed] = useState(false);
  const trigger = TRIGGER[a.trigger.type];
  return (
    <div
      className={cn(
        "group relative flex flex-col gap-4 rounded-2xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.25)]",
        !a.enabled && "opacity-70"
      )}
    >
      <button aria-label={`Abrir ${a.name}`} className="absolute inset-0 rounded-2xl" onClick={onOpen} type="button" />
      <div className="flex items-start gap-3">
        <AgentAvatar agent={a} className="size-12 text-2xl" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{a.name || "Sem nome"}</div>
          <div className="text-[11px] text-muted-foreground">editado {ago(a.updatedAt)}</div>
        </div>
        <button
          aria-label={a.enabled ? "Pausar agente" : "Ativar agente"}
          className={cn(
            "relative z-10 h-6 w-10 shrink-0 rounded-full transition-colors",
            a.enabled ? "bg-emerald-500" : "bg-foreground/20"
          )}
          onClick={() => saveAgent({ ...a, enabled: !a.enabled })}
          title={a.enabled ? "Ativo · clique para pausar" : "Pausado · clique para ativar"}
          type="button"
        >
          <span className={cn("absolute top-1 size-4 rounded-full bg-white shadow transition-all", a.enabled ? "left-5" : "left-1")} />
        </button>
      </div>
      <p className="line-clamp-2 min-h-10 text-muted-foreground text-sm">
        {a.description || a.prompt || "Sem descrição"}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Tag icon={trigger.icon}>{trigger.label}</Tag>
        <Tag icon="IconSparklesSoft">{modelName(a.model)}</Tag>
        <Tag icon="IconToolbox">{a.allowedTools.length}</Tag>
        {a.mcpServers.length ? <Tag icon="IconConnectors1">{a.mcpServers.length} MCP</Tag> : null}
        {a.subagents.length ? <Tag icon="IconAgentNetwork">{a.subagents.length}</Tag> : null}
      </div>
      <div className="mt-auto grid grid-cols-3 gap-2 border-t pt-3 text-[11px]">
        <Stat label="Próxima" value={a.trigger.type === "schedule" && a.enabled ? (p.validCron ? when(p.next).split(",")[0] ?? "—" : "cron inválido") : "—"} />
        <Stat label="30 dias" value={a.trigger.type === "schedule" ? `${p.runs}×` : "—"} />
        <Stat label="Teto/mês" value={p.capUsd === null ? (a.trigger.type === "schedule" ? "sem limite" : "—") : usd(p.capUsd)} warn={p.capUsd === null && a.trigger.type === "schedule"} />
      </div>
      <div className="absolute top-3 right-16 z-10 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        <SmallBtn icon="IconSquareBehindSquare1" label="Duplicar" onClick={() => duplicateAgent(a)} />
        <SmallBtn
          danger={armed}
          icon="IconTrashCan"
          label={armed ? "Clique de novo para excluir" : "Excluir"}
          onClick={() => (armed ? deleteAgent(a.id) : setArmed(true))}
          onLeave={() => setArmed(false)}
        />
      </div>
    </div>
  );
}

function Tag({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] text-muted-foreground">
      <Icon className="size-3" name={icon} />
      {children}
    </span>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-muted-foreground">{label}</div>
      <div className={cn("truncate font-medium text-[12px] tabular-nums", warn && "text-amber-600 dark:text-amber-400")}>{value}</div>
    </div>
  );
}

function SmallBtn({
  icon,
  label,
  onClick,
  onLeave,
  danger,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  onLeave?: () => void;
  danger?: boolean;
}) {
  return (
    <button
      aria-label={label}
      className={cn(
        "flex size-7 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-sm hover:text-foreground",
        danger && "border-destructive bg-destructive text-white hover:text-white"
      )}
      onClick={onClick}
      onMouseLeave={onLeave}
      title={label}
      type="button"
    >
      <Icon className="size-3.5" name={icon} />
    </button>
  );
}

function Empty({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-3xl border border-dashed px-6 py-16 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-foreground/[0.06]">
        <Icon className="size-7" name="IconAgents" />
      </span>
      <div>
        <h2 className="font-semibold text-lg">Nenhum agente ainda</h2>
        <p className="mt-1 max-w-md text-muted-foreground text-sm">
          Comece com um modelo pronto (resumo diário, revisor de PRs, pesquisador…) ou do zero.
        </p>
      </div>
      <Button className="rounded-full" onClick={onCreate}>
        <Icon className="size-4" name="IconPlusSmall" />
        Criar o primeiro agente
      </Button>
    </div>
  );
}

/* ------------------------------ Consumption ------------------------------ */

function Panel({ title, sub, children, className }: { title: string; sub?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-4 rounded-2xl border bg-card p-5", className)}>
      <div>
        <h3 className="font-semibold text-sm">{title}</h3>
        {sub ? <p className="text-[12px] text-muted-foreground">{sub}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Split({ rows }: { rows: { label: string; n: number }[] }) {
  const total = rows.reduce((s, r) => s + r.n, 0) || 1;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 overflow-hidden rounded-full bg-foreground/[0.06]">
        {rows.map((r, i) => (
          <span className={cn("h-full", MODEL_TONE[i % MODEL_TONE.length])} key={r.label} style={{ width: `${(r.n / total) * 100}%` }} title={`${r.label}: ${r.n}`} />
        ))}
      </div>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r, i) => (
          <li className="flex items-center gap-2 text-sm" key={r.label}>
            <span className={cn("size-2.5 rounded-sm", MODEL_TONE[i % MODEL_TONE.length])} />
            <span className="min-w-0 flex-1 truncate">{r.label}</span>
            <span className="text-muted-foreground tabular-nums">{r.n}</span>
            <span className="w-10 text-right text-[12px] text-muted-foreground tabular-nums">{Math.round((r.n / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const countBy = <T,>(list: T[], key: (t: T) => string) => {
  const m = new Map<string, number>();
  for (const t of list) {
    const k = key(t);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
};

const TOOL_LABEL = new Map(TOOL_GROUPS.flatMap((g) => g.tools.map((t) => [t.name, t.label] as const)));

function UsageDashboard({ agents, projections }: { agents: Agent[]; projections: AgentProjection[] }) {
  if (agents.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground text-sm">
        Crie um agente para ver a projeção de consumo.
      </div>
    );
  }
  const sched = projections.filter((p) => p.agent.trigger.type === "schedule" && p.agent.enabled);
  const maxRuns = Math.max(1, ...sched.map((p) => p.runs));
  const byModel = countBy(agents, (a) => modelName(a.model));
  const byTrigger = countBy(agents, (a) => TRIGGER[a.trigger.type].label);
  const byPermission = countBy(agents, (a) => PERMISSION_MODES.find((m) => m.id === a.permissionMode)?.label ?? a.permissionMode);
  const tools = countBy(agents.flatMap((a) => a.allowedTools), (t) => t).slice(0, 8);
  const maxTool = Math.max(1, ...tools.map((t) => t.n));
  const risky = agents.filter((a) => a.permissionMode === "bypassPermissions" || (a.trigger.type === "schedule" && a.maxBudgetUsd === null));

  // Runs per day for the next 14 days (scheduled, enabled)
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  });
  const perDay = days.map((d, i) => ({
    d,
    n: sched.reduce((s, p) => s + (p.byDay[i] ?? 0), 0),
  }));
  const maxDay = Math.max(0.0001, ...perDay.map((x) => x.n));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2 rounded-xl border bg-card px-4 py-3 text-[13px] text-muted-foreground">
        <Icon className="mt-0.5 size-4 shrink-0" name="IconInfoSimple" />
        <span>
          Projeção a partir das configurações de cada agente (agendamento e limite por execução). Os agentes rodam no
          seu servidor com o código gerado; o gasto real aparece no Console da Anthropic, em Usage.
        </span>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" sub="Execuções agendadas e teto de gasto nos próximos 30 dias" title="Por agente">
          {sched.length === 0 ? (
            <p className="py-6 text-center text-muted-foreground text-sm">Nenhum agente agendado e ativo.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {sched
                .sort((a, b) => b.runs - a.runs)
                .map((p) => (
                  <li className="grid grid-cols-[minmax(0,180px)_1fr_auto] items-center gap-3" key={p.agent.id}>
                    <span className="flex min-w-0 items-center gap-2">
                      <AgentAvatar agent={p.agent} className="size-7 text-sm" />
                      <span className="truncate text-sm">{p.agent.name}</span>
                    </span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-foreground/[0.06]">
                      <span className="block h-full rounded-full bg-foreground/70" style={{ width: `${(p.runs / maxRuns) * 100}%` }} />
                    </span>
                    <span className="w-36 text-right text-[12px] tabular-nums">
                      {p.runs}× ·{" "}
                      <span className={p.capUsd === null ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}>
                        {p.capUsd === null ? "sem limite" : usd(p.capUsd)}
                      </span>
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
        <Panel sub="Execuções agendadas por dia" title="Próximos 14 dias">
          <div className="flex h-36 items-end gap-1">
            {perDay.map(({ d, n }) => (
              <div className="flex flex-1 flex-col items-center gap-1" key={d.toISOString()}>
                <span className="w-full rounded-t-md bg-foreground/70" style={{ height: `${Math.max(2, (n / maxDay) * 110)}px` }} title={`${n} execuções`} />
                <span className="text-[9px] text-muted-foreground">{d.getDate()}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Panel title="Modelos">
          <Split rows={byModel} />
        </Panel>
        <Panel title="Gatilhos">
          <Split rows={byTrigger} />
        </Panel>
        <Panel title="Permissões">
          <Split rows={byPermission} />
        </Panel>
        <Panel title="Ferramentas mais usadas">
          <ul className="flex flex-col gap-2">
            {tools.map((t) => (
              <li className="flex flex-col gap-1" key={t.label}>
                <span className="flex justify-between text-[12px]">
                  <span className="truncate">{TOOL_LABEL.get(t.label) ?? t.label}</span>
                  <span className="text-muted-foreground tabular-nums">{t.n}</span>
                </span>
                <span className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.06]">
                  <span className="block h-full rounded-full bg-foreground/55" style={{ width: `${(t.n / maxTool) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {risky.length > 0 ? (
        <Panel sub="Pontos para revisar antes de rodar sozinho" title="Atenção">
          <ul className="flex flex-col gap-2">
            {risky.map((a) => (
              <li className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm" key={a.id}>
                <AgentAvatar agent={a} className="size-7 text-sm" />
                <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
                <span className="text-[12px] text-amber-700 dark:text-amber-400">
                  {[
                    a.permissionMode === "bypassPermissions" ? "ignora permissões" : "",
                    a.trigger.type === "schedule" && a.maxBudgetUsd === null ? "agendado sem limite de gasto" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel title="Todos os agentes">
        <div className="-mx-5 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-[12px] text-muted-foreground">
                <th className="px-5 py-2 font-medium">Agente</th>
                <th className="px-3 py-2 font-medium">Gatilho</th>
                <th className="px-3 py-2 font-medium">Modelo</th>
                <th className="px-3 py-2 text-right font-medium">Limite / exec.</th>
                <th className="px-3 py-2 text-right font-medium">30 dias</th>
                <th className="px-3 py-2 text-right font-medium">Teto / mês</th>
                <th className="px-5 py-2 font-medium">Próxima</th>
              </tr>
            </thead>
            <tbody>
              {projections.map((p) => (
                <tr className="border-b last:border-0" key={p.agent.id}>
                  <td className="px-5 py-2.5">
                    <span className="flex items-center gap-2">
                      <AgentAvatar agent={p.agent} className="size-7 text-sm" />
                      <span className="truncate">{p.agent.name}</span>
                      {!p.agent.enabled ? <span className="text-[11px] text-muted-foreground">(pausado)</span> : null}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {TRIGGER[p.agent.trigger.type].label}
                    {p.agent.trigger.type === "schedule" ? <code className="ml-1.5 text-[11px]">{p.agent.trigger.cron}</code> : null}
                  </td>
                  <td className="px-3 py-2.5">{modelName(p.agent.model)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{p.agent.maxBudgetUsd === null ? "—" : usd(p.agent.maxBudgetUsd)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{p.agent.trigger.type === "schedule" ? p.runs : "—"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{p.capUsd === null ? "—" : usd(p.capUsd)}</td>
                  <td className="px-5 py-2.5 text-muted-foreground">{when(p.next)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
