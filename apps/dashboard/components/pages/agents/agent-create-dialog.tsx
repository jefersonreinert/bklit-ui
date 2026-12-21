"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import {
  AGENT_TEMPLATES,
  CRON_PRESETS,
  PERMISSION_MODES,
} from "@/lib/agents/catalog";
import { createAgent, saveAgent } from "@/lib/agents/store";
import type { Agent, PermissionMode, TriggerType } from "@/lib/agents/types";
import { cronPlan, usd } from "@/lib/agents/usage";
import { AI_MODELS } from "@/lib/ai-models";
import { Icon, type IconName } from "@/lib/icons";
import { cn } from "@/lib/utils";
import { AgentAvatar, AgentIconGrid, agentIconName } from "./agent-editor";

/**
 * New agent in two steps: pick a starting template, then name, look, model,
 * trigger and limits, with a live preview and the monthly cap it implies.
 * The full editor (tools, MCP, subagents, code) opens right after.
 */


const TRIGGERS: { id: TriggerType; label: string; hint: string; icon: IconName }[] = [
  { id: "manual", label: "Manual", hint: "Você roda quando quiser", icon: "IconPlay" },
  { id: "schedule", label: "Agendado", hint: "Roda sozinho no horário", icon: "IconCalendarClock" },
  { id: "webhook", label: "Webhook", hint: "Disparado por outro sistema", icon: "IconLightning" },
];

const BUDGETS = [null, 0.25, 1, 5] as const;

export function AgentCreateDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [templateId, setTemplateId] = useState("blank");
  const template = AGENT_TEMPLATES.find((t) => t.id === templateId) ?? AGENT_TEMPLATES[0];
  const [draft, setDraft] = useState<Partial<Agent>>({});

  useEffect(() => {
    if (open) {
      setStep(1);
      setTemplateId("blank");
      setDraft({});
    }
  }, [open]);
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!(open && template)) {
    return null;
  }
  const base = template.draft;
  const v = { ...base, ...draft } as Agent;
  const set = (patch: Partial<Agent>) => setDraft((d) => ({ ...d, ...patch }));
  const plan = v.trigger.type === "schedule" ? cronPlan(v.trigger.cron) : null;
  const cap = plan && v.maxBudgetUsd !== null ? plan.perMonth * v.maxBudgetUsd : null;

  const pickTemplate = (id: string) => {
    setTemplateId(id);
    const t = AGENT_TEMPLATES.find((x) => x.id === id);
    setDraft(t ? { name: t.id === "blank" ? "" : t.draft.name } : {});
    setStep(2);
  };
  const create = () => {
    const agent = createAgent(templateId);
    saveAgent({
      ...agent,
      ...draft,
      icon: draft.icon ?? `ico:${agentIconName(agent.icon)}`,
      name: (draft.name ?? agent.name).trim() || agent.name,
    });
    onCreated(agent.id);
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center sm:p-6">
      <button
        aria-label="Fechar"
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-in fade-in"
        onClick={onClose}
        type="button"
      />
      <div
        aria-modal="true"
        className="chart-menu relative flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border bg-popover text-popover-foreground shadow-2xl animate-in fade-in slide-in-from-bottom-4 sm:rounded-3xl"
        role="dialog"
      >
        <div className="flex items-center gap-3 border-b px-6 py-4">
          <span className="flex size-9 items-center justify-center rounded-xl bg-foreground text-background">
            <Icon className="size-5" name="IconAgents" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-lg tracking-tight">Novo agente</h2>
            <p className="text-muted-foreground text-xs">
              Passo {step} de 2 · {step === 1 ? "escolha um ponto de partida" : "personalize"}
            </p>
          </div>
          <div className="hidden gap-1 sm:flex">
            {[1, 2].map((n) => (
              <span className={cn("h-1.5 w-8 rounded-full", n <= step ? "bg-foreground" : "bg-foreground/15")} key={n} />
            ))}
          </div>
          <button
            aria-label="Fechar"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
            onClick={onClose}
            type="button"
          >
            <Icon className="size-4" name="IconCrossSmall" />
          </button>
        </div>

        {step === 1 ? (
          <div className="grid gap-3 overflow-y-auto p-6 sm:grid-cols-2">
            {AGENT_TEMPLATES.map((t) => (
              <button
                className="group flex items-start gap-3 rounded-2xl border bg-background/50 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-md"
                key={t.id}
                onClick={() => pickTemplate(t.id)}
                type="button"
              >
                <AgentAvatar agent={t.draft} className="size-11 text-xl" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-semibold text-sm">{t.title}</span>
                  <span className="text-muted-foreground text-xs leading-relaxed">{t.hint}</span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    <Chip>{AI_MODELS.find((m) => m.id === t.draft.model)?.name.replace("Claude ", "") ?? t.draft.model}</Chip>
                    {t.draft.trigger.type === "schedule" ? <Chip>Agendado</Chip> : null}
                    {t.mcp?.length ? <Chip>{t.mcp.length} MCP</Chip> : null}
                    {t.subagents?.length ? <Chip>{t.subagents.length} subagentes</Chip> : null}
                  </span>
                </span>
                <Icon className="mt-1 size-4 shrink-0 rotate-180 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" name="IconChevronLeft" />
              </button>
            ))}
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[1fr_240px]">
            <div className="flex flex-col gap-5 p-6">
              <Field label="Nome">
                <input
                  autoFocus
                  className="h-10 w-full rounded-xl border bg-background/60 px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                  onChange={(e) => set({ name: e.target.value })}
                  placeholder="Ex.: Resumo das vendas"
                  value={v.name}
                />
              </Field>
              <Field label="O que ele faz (opcional)">
                <input
                  className="h-10 w-full rounded-xl border bg-background/60 px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                  onChange={(e) => set({ description: e.target.value })}
                  placeholder="Uma frase que aparece no card"
                  value={v.description}
                />
              </Field>
              <Field label="Ícone">
                <AgentIconGrid onPick={(icon) => set({ icon })} value={v.icon} />
              </Field>
              <Field label="Modelo">
                <div className="grid gap-2 sm:grid-cols-3">
                  {AI_MODELS.map((m) => (
                    <Option active={v.model === m.id} key={m.id} onClick={() => set({ model: m.id })}>
                      <span className="font-medium text-sm">{m.name.replace("Claude ", "")}</span>
                      <span className="text-[11px] text-muted-foreground leading-snug">{m.description}</span>
                    </Option>
                  ))}
                </div>
              </Field>
              <Field label="Quando roda">
                <div className="grid gap-2 sm:grid-cols-3">
                  {TRIGGERS.map((t) => (
                    <Option active={v.trigger.type === t.id} key={t.id} onClick={() => set({ trigger: { ...v.trigger, type: t.id } })}>
                      <span className="flex items-center gap-1.5 font-medium text-sm">
                        <Icon className="size-4" name={t.icon} />
                        {t.label}
                      </span>
                      <span className="text-[11px] text-muted-foreground">{t.hint}</span>
                    </Option>
                  ))}
                </div>
                {v.trigger.type === "schedule" ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {CRON_PRESETS.map((p) => (
                        <button
                          className={cn(
                            "rounded-full border px-3 py-1 text-[12px]",
                            v.trigger.cron === p.cron ? "border-foreground bg-foreground text-background" : "hover:bg-foreground/[0.07]"
                          )}
                          key={p.cron}
                          onClick={() => set({ trigger: { ...v.trigger, cron: p.cron } })}
                          type="button"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    <input
                      className={cn(
                        "h-9 w-full rounded-xl border bg-background/60 px-3 font-mono text-sm outline-none focus:ring-2 focus:ring-ring",
                        !plan && "border-destructive"
                      )}
                      onChange={(e) => set({ trigger: { ...v.trigger, cron: e.target.value } })}
                      placeholder="min hora dia mês semana"
                      value={v.trigger.cron}
                    />
                    <span className="text-[11px] text-muted-foreground">
                      {plan
                        ? `${plan.perMonth} execuções em 30 dias${plan.next ? ` · próxima ${plan.next.toLocaleString("pt-BR", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : ""}`
                        : "Cron inválido: use 5 campos, ex.: 0 8 * * 1-5"}
                    </span>
                  </div>
                ) : null}
              </Field>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Limite de gasto por execução">
                  <div className="flex flex-wrap gap-1.5">
                    {BUDGETS.map((b) => (
                      <button
                        className={cn(
                          "rounded-full border px-3 py-1 text-[12px]",
                          v.maxBudgetUsd === b ? "border-foreground bg-foreground text-background" : "hover:bg-foreground/[0.07]"
                        )}
                        key={String(b)}
                        onClick={() => set({ maxBudgetUsd: b })}
                        type="button"
                      >
                        {b === null ? "Sem limite" : usd(b)}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Máximo de turnos">
                  <input
                    className="h-9 w-28 rounded-xl border bg-background/60 px-3 text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
                    min={1}
                    onChange={(e) => set({ maxTurns: e.target.value ? Math.max(1, Number(e.target.value)) : null })}
                    type="number"
                    value={v.maxTurns ?? ""}
                  />
                </Field>
              </div>
              <Field label="Permissões">
                <SelectField
                  className="h-10 w-full rounded-xl border bg-background/60 px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
                  onChange={(e) => set({ permissionMode: e.target.value as PermissionMode })}
                  value={v.permissionMode}
                >
                  {PERMISSION_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.description}
                    </option>
                  ))}
                </SelectField>
              </Field>
            </div>

            {/* Preview */}
            <aside className="flex flex-col gap-3 border-t bg-foreground/[0.03] p-5 md:border-t-0 md:border-l">
              <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">Prévia</span>
              <div className="flex flex-col gap-3 rounded-2xl border bg-background/70 p-4">
                <AgentAvatar agent={v} className="size-12 text-2xl" />
                <div>
                  <div className="font-semibold">{v.name || "Sem nome"}</div>
                  <div className="line-clamp-3 text-muted-foreground text-xs">{v.description || template.hint}</div>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Chip>{AI_MODELS.find((m) => m.id === v.model)?.name.replace("Claude ", "") ?? v.model}</Chip>
                  <Chip>{TRIGGERS.find((t) => t.id === v.trigger.type)?.label}</Chip>
                  <Chip>{v.allowedTools.length} ferramentas</Chip>
                </div>
              </div>
              <div className="rounded-2xl border bg-background/70 p-4">
                <div className="text-[11px] text-muted-foreground">Teto mensal estimado</div>
                <div className="mt-1 font-semibold text-xl tabular-nums">
                  {v.trigger.type !== "schedule"
                    ? "Por execução"
                    : cap === null
                      ? "Sem teto"
                      : usd(cap)}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground leading-snug">
                  {v.trigger.type !== "schedule"
                    ? v.maxBudgetUsd === null
                      ? "Sem limite por execução."
                      : `Até ${usd(v.maxBudgetUsd)} cada vez que rodar.`
                    : cap === null
                      ? "Defina um limite por execução para controlar o gasto."
                      : `${plan?.perMonth ?? 0} execuções × ${usd(v.maxBudgetUsd ?? 0)}`}
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground leading-snug">
                Depois de criar, o editor abre para tarefa, ferramentas, servidores MCP, subagentes e o código pronto.
              </p>
            </aside>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t px-6 py-4">
          {step === 2 ? (
            <Button onClick={() => setStep(1)} variant="ghost">
              <Icon className="size-4" name="IconChevronLeft" />
              Modelos
            </Button>
          ) : (
            <span className="text-muted-foreground text-xs">Tudo pode ser mudado depois.</span>
          )}
          <div className="flex gap-2">
            <Button onClick={onClose} variant="outline">
              Cancelar
            </Button>
            {step === 2 ? (
              <Button disabled={v.trigger.type === "schedule" && !plan} onClick={create}>
                <Icon className="size-4" name="IconPlusSmall" />
                Criar agente
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="font-medium text-[13px]">{label}</span>
      {children}
    </div>
  );
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      aria-pressed={active}
      className={cn(
        "flex flex-col gap-0.5 rounded-xl border p-3 text-left transition-colors",
        active ? "border-foreground bg-foreground/[0.06] ring-1 ring-foreground" : "hover:bg-foreground/[0.04]"
      )}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-foreground/[0.07] px-2 py-0.5 text-[10.5px] text-muted-foreground">{children}</span>;
}
