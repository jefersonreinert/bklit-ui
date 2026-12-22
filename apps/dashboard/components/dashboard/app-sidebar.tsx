"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { documentStats, RESTAURANT_NAME } from "@/lib/data";
import { useT } from "@/lib/i18n";
import { Icon } from "@/lib/icons";
import { setLayoutPref, useLayoutPrefs } from "@/lib/layout-prefs";
import {
  NAV_SPACES,
  type NavItem,
  navItemFor,
  navSections,
  normalizePath,
} from "@/lib/nav";
import { usePreferences } from "@/lib/preferences";
import { useSyncStatus } from "@/lib/sync/convex-client";
import { cn } from "@/lib/utils";
import { BrandLogo } from "./brand-logo";
import { LanguagePicker } from "./language-picker";
import { ProfileAvatar } from "./profile-avatar";
import { ScopeSwitcher } from "./scope-switcher";
import { ThemeToggle } from "./theme-toggle";

/** Logo and app name; both are edited in Configurações (tap to open). */
export function SidebarBrand({ onNavigate }: { onNavigate?: () => void }) {
  const t = useT();
  const { appName, tagline } = usePreferences();
  return (
    <Link
      className="flex min-w-0 items-center gap-3 rounded-lg px-2 transition-opacity hover:opacity-80"
      href="/configuracoes"
      onClick={onNavigate}
      title="Editar nome e ícone"
    >
      <BrandLogo animated className="size-9" />
      <div className="flex min-w-0 flex-col leading-tight">
        <span className="truncate font-semibold">
          {appName || RESTAURANT_NAME}
        </span>
        <span className="truncate text-muted-foreground text-xs">
          {tagline || t("Gestão do restaurante")}
        </span>
      </div>
    </Link>
  );
}

/** Theme, notifications and profile (they used to be in the top bar). */
export function SidebarTools({ onNavigate }: { onNavigate?: () => void }) {
  const prefs = usePreferences();
  const t = useT();
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <div className="flex shrink-0 items-center gap-1">
        <ThemeToggle className="flex-1 justify-between [&>button]:flex-1 [&>button]:justify-center [&_span]:hidden" />
        <button
          aria-label={t("Notificações")}
          className="relative flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
          type="button"
        >
          <Icon className="size-4" name="IconBell" />
          <span className="absolute top-2 right-2 size-2 rounded-full bg-foreground" />
        </button>
        <Link
          aria-label={`Configurações de ${prefs.name}`}
          className="flex shrink-0 rounded-full transition-opacity hover:opacity-80"
          href="/configuracoes"
          onClick={onNavigate}
          title={`${prefs.name} · Configurações`}
        >
          <ProfileAvatar fallbackClassName="text-xs" />
        </Link>
      </div>
      <LanguagePicker onPick={onNavigate} />
    </div>
  );
}

/** Groups the person closed in the menu (kept on this device). */
const CLOSED_KEY = "cb:nav:closed";

function useClosedGroups(): [Set<string>, (id: string) => void] {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "[]");
      if (Array.isArray(saved)) {
        setClosed(new Set(saved.map(String)));
      }
    } catch {
      // private mode or bad data
    }
  }, []);
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      try {
        localStorage.setItem(CLOSED_KEY, JSON.stringify([...next]));
      } catch {
        // private mode
      }
      return next;
    });
  return [closed, toggle];
}

function NavLink({
  item,
  active,
  rail,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  rail: boolean;
  onNavigate?: () => void;
}) {
  const t = useT();
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-lg py-1.5 text-sm transition-colors",
        rail ? "justify-center px-0 py-2" : "px-3",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
      )}
      href={item.href}
      onClick={onNavigate}
      title={rail ? t(item.label) : undefined}
    >
      <Icon className={cn("size-4", active && "text-brand")} name={item.icon} />
      {rail ? null : <span className="flex-1 truncate">{t(item.label)}</span>}
      {!rail && item.href === "/documentos" && documentStats.expired > 0 ? (
        <Badge variant="destructive">{documentStats.expired}</Badge>
      ) : null}
    </Link>
  );
}

export function SidebarNav({
  onNavigate,
  rail = false,
}: {
  onNavigate?: () => void;
  /** Collapsed desktop menu: icons only (name in the tooltip) */
  rail?: boolean;
}) {
  const pathname = normalizePath(usePathname());
  const t = useT();
  const activeHref = navItemFor(pathname)?.href;
  const [closed, toggle] = useClosedGroups();
  const sections = navSections();

  return (
    // Themed overlay scrollbar (shadcn ScrollArea) instead of the browser's
    // own, which on Windows is a thick grey bar that ignores the theme
    <ScrollArea className="-mx-2 min-h-0 flex-1 overscroll-contain">
      <nav
        aria-label={t("Navegação principal")}
        className={cn("flex flex-col gap-0.5 px-2", !rail && "pr-3")}
      >
        {NAV_SPACES.map((space) => {
          const groups = sections.filter((s) => s.space === space.id);
          if (groups.length === 0) {
            return null;
          }
          return (
            <div className="flex flex-col gap-0.5" key={space.id}>
              {rail ? (
                <span className="mx-auto my-2 h-px w-6 bg-border" />
              ) : (
                <span className="px-3 pt-3 pb-1 font-semibold text-[11px] text-muted-foreground/80 uppercase tracking-wider first:pt-0">
                  {t(space.label)}
                </span>
              )}
              {groups.map((g) => {
                const hasActive = g.items.some((i) => i.href === activeHref);
                const open = rail || hasActive || !closed.has(g.id);
                return (
                  <div className="flex flex-col gap-0.5" key={g.id}>
                    {rail ? null : (
                      <button
                        aria-expanded={open}
                        className="flex items-center gap-1 rounded-md px-3 py-1 text-left text-muted-foreground text-xs hover:text-sidebar-foreground"
                        onClick={() => toggle(g.id)}
                        type="button"
                      >
                        <span className="flex-1 truncate">{t(g.label)}</span>
                        <Icon
                          className={cn(
                            "size-3.5 transition-transform",
                            open ? "" : "-rotate-90"
                          )}
                          name="IconChevronDownSmall"
                        />
                      </button>
                    )}
                    {open
                      ? g.items.map((item) => (
                          <NavLink
                            active={item.href === activeHref}
                            item={item}
                            key={item.href}
                            onNavigate={onNavigate}
                            rail={rail}
                          />
                        ))
                      : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </nav>
    </ScrollArea>
  );
}

const SYNC_LABEL = {
  synced: "Sincronizado (Convex)",
  connecting: "Conectando ao Convex…",
  locked: "Sincronização bloqueada: digite o código de acesso",
} as const;

/** Whether this device is syncing with the central database. */
function SyncBadge() {
  const status = useSyncStatus();
  const t = useT();
  if (status === "off") {
    return null;
  }
  return (
    <p className="mt-2 flex items-center gap-1.5 border-t pt-2 text-muted-foreground">
      <Icon
        className={cn("size-3.5", status === "synced" && "text-success")}
        name={status === "synced" ? "IconCloudCheck" : "IconCloud"}
      />
      {t(SYNC_LABEL[status])}
    </p>
  );
}

export function SidebarFooterCard() {
  const t = useT();
  return (
    <div className="rounded-xl border bg-card p-3 text-xs">
      <div className="mb-1 flex items-center gap-2 font-medium text-sm">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-success" />
        </span>
        {t("Aberto agora")}
      </div>
      <p className="text-muted-foreground">
        {t("Serviço do jantar")} · 18h – 23h30
      </p>
      <SyncBadge />
    </div>
  );
}

function CollapseButton({ collapsed }: { collapsed: boolean }) {
  const t = useT();
  const label = collapsed ? t("Expandir menu") : t("Recolher menu");
  return (
    <button
      aria-label={label}
      className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
      onClick={() => setLayoutPref("sidebarCollapsed", !collapsed)}
      title={label}
      type="button"
    >
      <Icon className="size-4" name="IconLayoutAlignLeft" />
    </button>
  );
}

export function AppSidebar() {
  const { sidebarCollapsed: collapsed } = useLayoutPrefs();
  if (collapsed) {
    return (
      <aside className="acrylic sticky top-0 hidden h-dvh w-16 shrink-0 flex-col items-center gap-4 border-r bg-sidebar px-2 py-4 lg:flex print:hidden">
        <Link
          className="flex rounded-lg transition-opacity hover:opacity-80"
          href="/configuracoes"
          title="Editar nome e ícone"
        >
          <BrandLogo animated className="size-9" />
        </Link>
        <CollapseButton collapsed />
        <ScopeSwitcher rail />
        <div className="flex min-h-0 w-full flex-1 flex-col">
          <SidebarNav rail />
        </div>
        <Link
          aria-label="Configurações"
          className="flex shrink-0 rounded-full transition-opacity hover:opacity-80"
          href="/configuracoes"
        >
          <ProfileAvatar fallbackClassName="text-xs" />
        </Link>
      </aside>
    );
  }
  return (
    <aside className="acrylic sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r bg-sidebar p-4 lg:flex print:hidden">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <SidebarBrand />
        </div>
        <CollapseButton collapsed={false} />
      </div>
      <ScopeSwitcher />
      <SidebarTools />
      <SidebarNav />
      <div className="shrink-0">
        <SidebarFooterCard />
      </div>
    </aside>
  );
}
