"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { deleteAgent, duplicateAgent, saveAgent } from "@/lib/agents/store";
import type { Agent } from "@/lib/agents/types";
import { Icon, type IconName } from "@/lib/icons";
import { isLogo } from "@/lib/notes/svgl";
import { cn } from "@/lib/utils";
import { AssetPicker } from "../notes/note-assets";
import { NoteIcon } from "../notes/note-hero";
import {
  ModelSection,
  PermissionsSection,
  TaskSection,
  TriggerSection,
} from "./agent-basics";
import { AgentCode } from "./agent-code";
import { McpSection, SubagentsSection } from "./agent-connections";
import { ToolsSection } from "./agent-tools";
import { Segmented } from "./agent-ui";

type View = "config" | "code";

const VIEWS: { id: View; label: string }[] = [
  { id: "config", label: "Configurar" },
  { id: "code", label: "Código do SDK" },
];

/** Neutral, monochrome icons for agents (no emoji). Stored as "ico:<name>". */
export const AGENT_ICONS: IconName[] = [
  "IconRobot",
  "IconAgents",
  "IconBrain",
  "IconChart1",
  "IconLineChart2",
  "IconMagnifyingGlass",
  "IconNotebook",
  "IconEmail1",
  "IconBubbleText",
  "IconNewspaper",
  "IconCalendarClock",
  "IconLightning",
  "IconShieldCheck",
  "IconFolders",
  "IconCode",
  "IconConsole",
  "IconGlobe",
  "IconTarget",
  "IconRocket",
  "IconCoins",
  "IconToolbox",
  "IconBook",
  "IconForkKnife",
  "IconStore1",
];

const DEFAULT_ICON = "ico:IconRobot";

/** Older agents and templates saved an emoji: show a neutral icon instead. */
const EMOJI_ICON: Record<string, IconName> = {
  "🤖": "IconRobot",
  "📊": "IconChart1",
  "📈": "IconLineChart2",
  "🧠": "IconBrain",
  "🔎": "IconMagnifyingGlass",
  "🔍": "IconMagnifyingGlass",
  "📝": "IconNotebook",
  "🗒️": "IconNotebook",
  "📬": "IconEmail1",
  "✉️": "IconEmail1",
  "💬": "IconBubbleText",
  "📰": "IconNewspaper",
  "⚡": "IconLightning",
  "🛡️": "IconShieldCheck",
  "🗂️": "IconFolders",
  "💻": "IconCode",
  "🧑‍💻": "IconCode",
  "🌐": "IconGlobe",
  "🎯": "IconTarget",
  "🚀": "IconRocket",
  "💰": "IconCoins",
  "🛠️": "IconToolbox",
  "📚": "IconBook",
  "🍽️": "IconForkKnife",
};

export function agentIconName(icon: string): IconName {
  if (icon.startsWith("ico:")) {
    return icon.slice(4) as IconName;
  }
  return EMOJI_ICON[icon] ?? "IconRobot";
}

/** Agent icon: a neutral line icon, or a library image / svgl logo. */
export function AgentAvatar({
  agent,
  className,
}: {
  agent: Pick<Agent, "icon" | "color">;
  className?: string;
}) {
  const image = agent.icon.startsWith("att:") || isLogo(agent.icon);
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-foreground/[0.04] text-foreground",
        className
      )}
    >
      {image ? (
        <NoteIcon className="size-[0.95em]" icon={agent.icon} />
      ) : (
        <Icon className="size-[0.95em]" name={agentIconName(agent.icon || DEFAULT_ICON)} />
      )}
    </span>
  );
}

/** Grid of the neutral icons (editor header and creation dialog). */
export function AgentIconGrid({
  value,
  onPick,
}: {
  value: string;
  onPick: (icon: string) => void;
}) {
  const current = value.startsWith("att:") || isLogo(value) ? null : agentIconName(value);
  return (
    <div className="grid grid-cols-8 gap-1">
      {AGENT_ICONS.map((n) => (
        <button
          aria-label={n.replace("Icon", "")}
          aria-pressed={current === n}
          className={cn(
            "flex size-9 items-center justify-center rounded-lg text-foreground/75 transition-colors hover:bg-foreground/[0.07] hover:text-foreground",
            current === n && "bg-foreground text-background hover:bg-foreground hover:text-background"
          )}
          key={n}
          onClick={() => onPick(`ico:${n}`)}
          type="button"
        >
          <Icon className="size-[18px]" name={n} />
        </button>
      ))}
    </div>
  );
}

function LookPicker({
  agent,
  onChange,
}: {
  agent: Agent;
  onChange: (patch: Partial<Agent>) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        aria-expanded={open}
        aria-label="Trocar ícone do agente"
        className="rounded-xl transition-transform hover:scale-105"
        onClick={() => setOpen((o) => !o)}
        type="button"
      >
        <AgentAvatar agent={agent} className="size-12 text-2xl" />
      </button>
      {open ? (
        <div className="chart-menu absolute top-14 left-0 z-50 flex w-[328px] flex-col gap-2 rounded-2xl border bg-popover p-2 shadow-xl">
          <AgentIconGrid
            onPick={(icon) => {
              onChange({ icon });
              setOpen(false);
            }}
            value={agent.icon}
          />
          <div className="flex items-center justify-between border-t px-1 pt-2">
            <AssetPicker
              hasValue={agent.icon !== DEFAULT_ICON}
              mode="icon"
              onPick={(icon) => {
                onChange({ icon: icon ?? DEFAULT_ICON });
                setOpen(false);
              }}
            >
              <button className="rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground" type="button">
                Usar imagem ou logo…
              </button>
            </AssetPicker>
            <button
              className="rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
              onClick={() => setOpen(false)}
              type="button"
            >
              Fechar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Header({
  agent,
  onChange,
  onBack,
  onSelect,
}: {
  agent: Agent;
  onChange: (patch: Partial<Agent>) => void;
  onBack: () => void;
  onSelect: (id: string | null) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button onClick={onBack} size="sm" type="button" variant="ghost">
          <Icon name="IconChevronLeft" />
          Agentes
        </Button>
      </div>
      <div className="flex items-start gap-3">
        <LookPicker agent={agent} onChange={onChange} />
        <div className="flex min-w-0 flex-1 flex-col">
          <input
            aria-label="Nome do agente"
            className="w-full min-w-0 bg-transparent font-semibold text-xl tracking-tight outline-none md:text-2xl"
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Nome do agente"
            value={agent.name}
          />
          <input
            aria-label="Descrição do agente"
            className="w-full min-w-0 bg-transparent text-muted-foreground text-sm outline-none"
            onChange={(e) => onChange({ description: e.target.value })}
            placeholder="Para que serve este agente?"
            value={agent.description}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label
          className="mr-auto flex items-center gap-2 text-sm"
          htmlFor={`${agent.id}-enabled`}
        >
          <Switch
            checked={agent.enabled}
            id={`${agent.id}-enabled`}
            onCheckedChange={(enabled) => onChange({ enabled })}
          />
          {agent.enabled ? "Ativo" : "Pausado"}
        </label>
        <Button
          onClick={() => onSelect(duplicateAgent(agent).id)}
          size="sm"
          type="button"
          variant="outline"
        >
          <Icon name="IconSquareBehindSquare1" />
          Duplicar
        </Button>
        {confirm ? (
          <Button
            onClick={() => {
              deleteAgent(agent.id);
              onSelect(null);
            }}
            size="sm"
            type="button"
            variant="destructive"
          >
            Confirmar exclusão
          </Button>
        ) : (
          <Button
            onClick={() => setConfirm(true)}
            size="sm"
            type="button"
            variant="outline"
          >
            <Icon name="IconTrashCan" />
            Excluir
          </Button>
        )}
      </div>
    </div>
  );
}

export function AgentEditor({
  agent,
  onBack,
  onSelect,
}: {
  agent: Agent;
  onBack: () => void;
  onSelect: (id: string | null) => void;
}) {
  const [view, setView] = useState<View>("config");
  const onChange = (patch: Partial<Agent>) => saveAgent({ ...agent, ...patch });
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-4 md:p-8">
      <Header
        agent={agent}
        key={agent.id}
        onBack={onBack}
        onChange={onChange}
        onSelect={onSelect}
      />
      <div className="sm:w-80">
        <Segmented
          label="Visualização"
          onChange={setView}
          options={VIEWS}
          value={view}
        />
      </div>
      {view === "config" ? (
        <div className="flex flex-col gap-4">
          <TaskSection agent={agent} onChange={onChange} />
          <ModelSection agent={agent} onChange={onChange} />
          <ToolsSection agent={agent} onChange={onChange} />
          <PermissionsSection agent={agent} onChange={onChange} />
          <McpSection agent={agent} onChange={onChange} />
          <SubagentsSection agent={agent} onChange={onChange} />
          <TriggerSection agent={agent} onChange={onChange} />
        </div>
      ) : (
        <AgentCode agent={agent} />
      )}
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Icon className="size-3.5" name="IconCheckmark1" />
        Salvo automaticamente neste dispositivo
      </p>
    </div>
  );
}
