"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useSyncExternalStore } from "react";
import { AgentDock } from "@/components/agent/agent-dock";
import { AppSidebar } from "@/components/dashboard/app-sidebar";
import { ClientOnly } from "@/components/dashboard/client-only";
import { FloatingMenu } from "@/components/dashboard/floating-menu";
import { InstallHint } from "@/components/dashboard/install-hint";
import { I18nRoot } from "@/lib/i18n/root";
import { navItemFor, normalizePath } from "@/lib/nav";

const noop = () => () => undefined;

/** `?embed` in the URL: the page is shown inside a home screen widget. */
function useEmbedded() {
  return useSyncExternalStore(
    noop,
    () => new URLSearchParams(window.location.search).has("embed"),
    () => false
  );
}

/**
 * The panel's frame: the sidebar, which on phones is a floating menu
 * button you can drag anywhere. There is no header bar, so pages get the
 * whole screen. The home screen (/) is full screen with its own wallpaper,
 * and pages embedded in a widget show only their content.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <I18nRoot>
      <AppFrame>{children}</AppFrame>
    </I18nRoot>
  );
}

function AppFrame({ children }: { children: ReactNode }) {
  const path = normalizePath(usePathname());
  const embedded = useEmbedded();

  // Public pages (contract signing, AI sommelier) and the printable
  // report: no panel frame, no agent
  if (path === "/assinar" || path === "/sommelier" || path === "/relatorio") {
    return <ClientOnly>{children}</ClientOnly>;
  }
  // The bars' public websites: beige from the first paint
  if (path === "/site" || path.startsWith("/site/")) {
    return (
      <ClientOnly fallback={<div className="min-h-dvh bg-[#f0eee6]" />}>
        {children}
      </ClientOnly>
    );
  }
  if (path === "/") {
    return (
      <ClientOnly fallback={<div className="min-h-dvh bg-[#141413]" />}>
        {children}
        <AgentDock />
      </ClientOnly>
    );
  }
  if (embedded) {
    return (
      <main className="min-h-dvh p-3">
        <ClientOnly>{children}</ClientOnly>
      </main>
    );
  }
  return (
    <div className="relative flex min-h-dvh">
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)]">
        <InstallHint />
        <FloatingMenu />
        <h1 className="sr-only">{navItemFor(path)?.label ?? "Painel"}</h1>
        <main className="flex-1 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:p-6 md:pt-[calc(1.5rem+env(safe-area-inset-top))]">
          <ClientOnly>
            {children}
            <AgentDock />
          </ClientOnly>
        </main>
      </div>
    </div>
  );
}
