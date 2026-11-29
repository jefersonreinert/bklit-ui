"use client";

import {
  BrainIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  CodeIcon,
  EyeIcon,
  FileSearch2Icon,
  LanguagesIcon,
  LayersIcon,
  SpeechIcon,
  VariableIcon,
  VideoIcon,
  Wand2Icon,
  WrenchIcon,
  ZapIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * AI model selector: the chosen model's logo and name in a pill (swapped
 * with a blur/slide when it changes), its capabilities as small icons, and
 * a menu of every model with logo, description and capabilities.
 * Adapted from the 21st.dev "motion-ai-model-selector" to this app's Base UI
 * menu/tooltip and a controlled value.
 */

export type ModelCapability =
  | "vision"
  | "thinking"
  | "code"
  | "speech"
  | "search"
  | "tools"
  | "multimodal"
  | "video"
  | "math"
  | "multilingual"
  | "creativity"
  | "fast";

export type ModelOption = {
  value: string;
  /** Logo URL (an SVG in /public is best). */
  image: string;
  name: string;
  /** Short name for the pill (defaults to `name`). */
  short?: string;
  /** Monochrome logo that must turn white in the dark theme. */
  darkInvertImage?: boolean;
  description: string;
  capabilities: ModelCapability[];
  /** Small tag after the name in the menu, e.g. "Groq · grátis". */
  tag?: string;
};

const spring = { type: "spring", stiffness: 500, damping: 35 } as const;

const capabilityStyles: Record<
  ModelCapability,
  { text: string; icon: ReactNode }
> = {
  thinking: { text: "Raciocínio", icon: <BrainIcon className="size-3.5" /> },
  code: { text: "Código", icon: <CodeIcon className="size-3.5" /> },
  vision: { text: "Lê imagens", icon: <EyeIcon className="size-3.5" /> },
  creativity: {
    text: "Criatividade",
    icon: <Wand2Icon className="size-3.5" />,
  },
  search: { text: "Pesquisa", icon: <FileSearch2Icon className="size-3.5" /> },
  speech: { text: "Voz", icon: <SpeechIcon className="size-3.5" /> },
  tools: { text: "Usa ferramentas", icon: <WrenchIcon className="size-3.5" /> },
  video: { text: "Vídeo", icon: <VideoIcon className="size-3.5" /> },
  multilingual: {
    text: "Vários idiomas",
    icon: <LanguagesIcon className="size-3.5" />,
  },
  multimodal: { text: "Multimodal", icon: <LayersIcon className="size-3.5" /> },
  math: { text: "Matemática", icon: <VariableIcon className="size-3.5" /> },
  fast: { text: "Muito rápido", icon: <ZapIcon className="size-3.5" /> },
};

function Logo({
  option,
  className,
}: {
  option: ModelOption;
  className?: string;
}) {
  return (
    // biome-ignore lint/performance/noImgElement: small static SVG logo
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt=""
      className={cn(
        "size-4 shrink-0",
        option.darkInvertImage && "dark:invert",
        className
      )}
      height={16}
      src={option.image}
      width={16}
    />
  );
}

function CapabilityBadge({ capability }: { capability: ModelCapability }) {
  const { text, icon } = capabilityStyles[capability];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="grid size-7 place-items-center rounded-full border bg-background/60 text-muted-foreground hover:bg-muted">
            {icon}
          </span>
        }
      />
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

export function AiModelSelector({
  models,
  value,
  onValueChange,
  suffix,
  showCapabilities = true,
  showDescription = true,
  className,
}: {
  models: ModelOption[];
  value: string;
  onValueChange: (value: string) => void;
  /** Muted text after the name in the pill (e.g. the effort level). */
  suffix?: (option: ModelOption) => ReactNode;
  showCapabilities?: boolean;
  showDescription?: boolean;
  className?: string;
}) {
  const selected =
    models.find((m) => m.value === value) ?? (models[0] as ModelOption);

  return (
    <TooltipProvider>
      <div className="flex min-w-0 items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Modelo"
            className={cn(
              "flex h-10 min-w-0 max-w-full shrink cursor-pointer select-none items-center gap-2 overflow-hidden rounded-full bg-muted/70 px-3.5 text-[15px] text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50",
              className
            )}
          >
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                className="flex min-w-0 items-center gap-2"
                exit={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                initial={{ opacity: 0, y: -8, filter: "blur(4px)" }}
                key={selected.value}
                transition={spring}
              >
                <Logo option={selected} />
                <span className="truncate font-medium">
                  {selected.short ?? selected.name}
                </span>
                {suffix ? (
                  <span className="shrink-0 text-muted-foreground">
                    {suffix(selected)}
                  </span>
                ) : null}
              </motion.span>
            </AnimatePresence>
            <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-80 max-w-[calc(100vw-2rem)] bg-popover/95 p-1.5"
            side="top"
            sideOffset={8}
          >
            {models.map((item, i) => {
              const active = item.value === selected.value;
              return (
                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  initial={{ opacity: 0, y: 6 }}
                  key={item.value}
                  transition={{ ...spring, delay: i * 0.02 }}
                >
                  <DropdownMenuItem
                    className={cn(
                      "group relative cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2",
                      active && "bg-foreground/5"
                    )}
                    onClick={() => onValueChange(item.value)}
                  >
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border bg-background">
                      <Logo className="size-[18px]" option={item} />
                    </span>
                    <span className="min-w-0 grow">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-medium text-sm">
                          {item.name}
                        </span>
                        {item.tag ? (
                          <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-[10px] text-muted-foreground">
                            {item.tag}
                          </span>
                        ) : null}
                      </span>
                      {showDescription ? (
                        <span className="mt-0.5 line-clamp-2 block text-muted-foreground text-xs leading-snug">
                          {item.description}
                        </span>
                      ) : null}
                      {showCapabilities ? (
                        <span className="mt-1.5 flex gap-1 text-muted-foreground">
                          {item.capabilities.map((c) => (
                            <span
                              className="grid size-5 place-items-center rounded-md border"
                              key={c}
                              title={capabilityStyles[c].text}
                            >
                              {capabilityStyles[c].icon}
                            </span>
                          ))}
                        </span>
                      ) : null}
                    </span>
                    {active ? (
                      <CheckIcon className="mt-1 size-4 shrink-0" />
                    ) : null}
                  </DropdownMenuItem>
                </motion.div>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        {showCapabilities ? (
          <div className="hidden items-center gap-1 lg:flex">
            <AnimatePresence initial={false} mode="popLayout">
              {selected.capabilities.map((c) => (
                <motion.span
                  animate={{ opacity: 1, scale: 1 }}
                  className="inline-flex"
                  exit={{ opacity: 0, scale: 0.9 }}
                  initial={{ opacity: 0, scale: 0.9 }}
                  key={`${selected.value}-${c}`}
                  layout
                  transition={spring}
                >
                  <CapabilityBadge capability={c} />
                </motion.span>
              ))}
            </AnimatePresence>
          </div>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

export default AiModelSelector;
