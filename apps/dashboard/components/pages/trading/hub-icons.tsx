import type { ReactNode } from "react";
import { Icon, type IconName } from "@/lib/icons";

/**
 * Line icons for the chart's analysis hub (24px grid, 1.5 stroke), in the
 * same family as the app icons. Names that aren't here fall back to <Icon>.
 */
const PATHS = {
  layout: <rect height="14" rx="1.5" width="17" x="3.5" y="5" />,
  manage: (
    <>
      <rect height="13" rx="2" width="14" x="3" y="3.5" />
      <path d="M6 13l3-3.5 2.5 2 3-4" />
      <circle cx="17.5" cy="17.5" r="3.5" />
      <circle cx="17.5" cy="17.5" r="1.1" />
    </>
  ),
  settings: (
    <>
      <path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  new: (
    <>
      <path d="M14 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v7" />
      <path d="M6 13l3-3.5 2.5 2 3-4" />
      <path d="M19.5 15.5v7M16 19h7" />
    </>
  ),
  save: (
    <>
      <path d="M8 18.5H7a4.5 4.5 0 1 1 1.2-8.85A6 6 0 0 1 19.4 11 3.5 3.5 0 0 1 18 18.5h-2" />
      <path d="M12 12.5V21M9 15.5l3-3 3 3" />
    </>
  ),
  open: (
    <>
      <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H10l2 2.5h7.5A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z" />
      <path d="M3 10.5h18" />
    </>
  ),
  trade: (
    <>
      <path d="M3 13l5-4 4 3 8-7" />
      <path d="M3 18.5l5-4 4 3 8-7" />
    </>
  ),
  indicators: (
    <>
      <path d="M5 20v-5h3v5M10.5 20v-8h3v8M16 20v-6h3v6M3.5 20h17" />
      <path d="M4 10.5L9 6l4 2.5L20 3" />
    </>
  ),
  compare: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  alerts: (
    <>
      <circle cx="12" cy="13" r="7" />
      <path d="M12 9.5V13l2.5 1.5M3.8 6.2L6.5 3.5M20.2 6.2L17.5 3.5" />
    </>
  ),
  replay: (
    <>
      <path d="M11 6.5L4.5 12l6.5 5.5z" />
      <path d="M19.5 6.5L13 12l6.5 5.5z" />
    </>
  ),
  templates: (
    <>
      <rect height="6.5" rx="1.5" width="6.5" x="4" y="4" />
      <rect height="6.5" rx="1.5" width="6.5" x="13.5" y="4" />
      <rect height="6.5" rx="1.5" width="6.5" x="4" y="13.5" />
      <rect height="6.5" rx="1.5" width="6.5" x="13.5" y="13.5" />
    </>
  ),
  chartType: (
    <>
      <path d="M7.5 3v4M7.5 16v5M16.5 5v4M16.5 15v4" />
      <rect height="9" rx="1" width="4" x="5.5" y="7" />
      <rect height="6" rx="1" width="4" x="14.5" y="9" />
    </>
  ),
  objectTree: (
    <>
      <path d="M12 4l9 5-9 5-9-5z" />
      <path d="M3 14l9 5 9-5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.75" fill="currentColor" r="0.6" />
    </>
  ),
  financials: <path d="M4 20v-6h4v6M10 20V9h4v11M16 20V5h4v15M3 20h18" />,
  forecast: (
    <>
      <path d="M3 17.5l4.5-4.5 3 3" />
      <path d="M10.5 16L20 6.5M15 6.5h5v5M12 3v18" strokeDasharray="2 2" />
    </>
  ),
  technicals: (
    <>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="M12 16l3.5-5" />
      <circle cx="12" cy="16.5" r="1.2" />
    </>
  ),
  pine: (
    <>
      <path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14" />
    </>
  ),
  voice: <path d="M4 10.5v3M7.5 8v8M11 5v14M14.5 8.5v7M18 6.5v11M21 10.5v3" />,
  idea: (
    <>
      <path d="M9.5 16.5c0-1-.4-1.7-1.1-2.3a6 6 0 1 1 7.2 0c-.7.6-1.1 1.3-1.1 2.3z" />
      <path d="M9.5 19h5M10.5 21.5h3M12 6.5v5M9.5 9h5" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type HubIconName = keyof typeof PATHS;

export function HubIcon({
  name,
  className,
}: {
  name: HubIconName | IconName;
  className?: string;
}) {
  if (name in PATHS) {
    return (
      <svg
        aria-hidden="true"
        className={className}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.5}
        viewBox="0 0 24 24"
      >
        {PATHS[name as HubIconName]}
      </svg>
    );
  }
  return <Icon className={className} name={name as IconName} />;
}
