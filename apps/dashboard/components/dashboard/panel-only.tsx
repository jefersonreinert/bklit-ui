"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Panel services (note and store sync, update checks) that must not run
 * on a bar's public website: visitors have no panel data to sync, and a
 * slow sync would take the page down with it.
 */
export function PanelOnly({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/+$/, "");
  return /\/site(\/|$)/.test(path) ? null : children;
}
