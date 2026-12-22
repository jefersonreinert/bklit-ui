"use client";

import { useEffect, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Icon } from "@/lib/icons";
import { getCompany, setCompany, useCompany } from "@/lib/pos/store";
import { ALL_BARS, getScope, setScope, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";
import { useActiveVenues, type Venue, venueLogo } from "@/lib/venues";

/** A venue's logo in a small white tile, or its initials in its colour. */
export function VenueMark({
  venue,
  className,
}: {
  venue: Pick<Venue, "name" | "logo" | "color"> | undefined;
  className?: string;
}) {
  const logo = venueLogo(venue);
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-0.5 ring-1 ring-foreground/10",
        className
      )}
    >
      {logo ? (
        // biome-ignore lint/performance/noImgElement: static brand file
        <img
          alt=""
          className="max-h-full max-w-full object-contain"
          height={28}
          src={logo}
          width={28}
        />
      ) : (
        <span className="font-semibold text-xs" style={{ color: venue?.color }}>
          {(venue?.name ?? "?").slice(0, 2).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function AllMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground",
        className
      )}
    >
      <Icon className="size-4" name="IconStore1" />
    </span>
  );
}

/**
 * Keeps the POS business and the global bar in step, both ways. Reads the
 * live values (not the first render's, which during page load are the
 * defaults) so a ?bar= link is never overridden by the POS's last business.
 */
function useFollowPos() {
  const company = useCompany();
  const last = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when the POS business changes
  useEffect(() => {
    const scope = getScope();
    const live = getCompany();
    if (last.current === null) {
      // On load the chosen bar wins (e.g. a ?bar= link)
      last.current = live;
      if (scope !== ALL_BARS && live !== scope) {
        setCompany(scope);
        last.current = scope;
      }
      return;
    }
    if (live === last.current) {
      return;
    }
    last.current = live;
    // Later, switching business inside the POS moves the whole app
    if (scope !== ALL_BARS && live !== scope) {
      setScope(live);
    }
  }, [company]);
}

/**
 * The bar the whole app is looking at, at the top of the sidebar: search,
 * logos and "Todos os bares". Scales to many venues (filter as you type).
 */
export function ScopeSwitcher({
  rail = false,
  onPick,
}: {
  /** Collapsed sidebar: logo only. */
  rail?: boolean;
  onPick?: () => void;
}) {
  const scope = useScope();
  useFollowPos();
  const venues = useActiveVenues();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  if (!venues?.length) {
    return null;
  }
  const current = venues.find((v) => v.key === scope);
  const label = current?.name ?? "Todos os bares";
  const q = query.trim().toLowerCase();
  const shown = q
    ? venues.filter((v) =>
        [v.name, v.key, v.brand, v.region, v.tagline]
          .filter(Boolean)
          .some((s) => String(s).toLowerCase().includes(q))
      )
    : venues;
  const pick = (key: string) => {
    setScope(key);
    setOpen(false);
    setQuery("");
    onPick?.();
  };

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger
        render={
          <button
            aria-label={`Bar: ${label}`}
            className={cn(
              "flex w-full min-w-0 items-center gap-2.5 rounded-xl text-left transition-colors hover:bg-sidebar-accent/60",
              rail ? "justify-center p-1" : "border bg-card p-2"
            )}
            title={rail ? label : undefined}
            type="button"
          >
            {current ? <VenueMark venue={current} /> : <AllMark />}
            {rail ? null : (
              <>
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate font-medium text-sm">{label}</span>
                  <span className="truncate text-muted-foreground text-xs">
                    {current
                      ? (current.tagline ?? current.region ?? "Bar")
                      : `${venues.length} bares`}
                  </span>
                </span>
                <Icon
                  className="size-4 shrink-0 text-muted-foreground"
                  name="IconChevronGrabberVertical"
                />
              </>
            )}
          </button>
        }
      />
      <PopoverContent
        align="start"
        className="w-72 gap-2 bg-background p-2"
        side={rail ? "right" : "bottom"}
      >
        {venues.length > 6 ? (
          <div className="flex items-center gap-2 rounded-lg border px-2">
            <Icon
              className="size-4 text-muted-foreground"
              name="IconSearchMenu"
            />
            <input
              aria-label="Buscar bar"
              className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none"
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar bar…"
              value={query}
            />
          </div>
        ) : null}
        <div className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
          {q ? null : (
            <ScopeRow
              active={scope === ALL_BARS}
              hint={`${venues.length} bares juntos`}
              label="Todos os bares"
              mark={<AllMark />}
              onClick={() => pick(ALL_BARS)}
            />
          )}
          {shown.map((v) => (
            <ScopeRow
              active={scope === v.key}
              hint={v.tagline ?? v.region}
              key={v.key}
              label={v.name}
              mark={<VenueMark venue={v} />}
              onClick={() => pick(v.key)}
            />
          ))}
          {shown.length === 0 ? (
            <p className="px-2 py-3 text-center text-muted-foreground text-sm">
              Nenhum bar encontrado.
            </p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ScopeRow({
  active,
  label,
  hint,
  mark,
  onClick,
}: {
  active: boolean;
  label: string;
  hint?: string;
  mark: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      className={cn(
        "flex w-full min-w-0 items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-muted",
        active && "bg-muted"
      )}
      onClick={onClick}
      type="button"
    >
      {mark}
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-medium text-sm">{label}</span>
        {hint ? (
          <span className="truncate text-muted-foreground text-xs">{hint}</span>
        ) : null}
      </span>
      {active ? (
        <Icon className="size-4 text-brand" name="IconCheckmark2Small" />
      ) : null}
    </button>
  );
}
