"use client";

import { imageSrc, usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";

/**
 * Brand mark shown in the header menu button and the sidebar.
 * Rendered with `currentColor` inside a tile so it adapts to every theme;
 * replaced by the icon uploaded in Configurações when there is one.
 *
 * `animated`: the mark breathes and a soft light sweeps across the tile
 * (globals.css, `.brand-logo-animated`). It works on any picture, so an
 * uploaded icon becomes an animated logo with no extra step. Off for
 * people who ask for reduced motion.
 */
export function BrandLogo({
  className,
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  const src = imageSrc(usePreferences(), "icon");
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative isolate flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg",
        src ? "bg-muted" : "bg-foreground text-background",
        animated && "brand-logo-animated",
        className
      )}
    >
      {src ? (
        // biome-ignore lint/performance/noImgElement: uploaded data URL / API image
        <img
          alt=""
          className="brand-logo-art size-full object-cover"
          height={36}
          src={src}
          width={36}
        />
      ) : (
        <svg
          className="brand-logo-art size-[58%]"
          fill="currentColor"
          style={{ flex: "none", lineHeight: 1 }}
          viewBox="0 0 24 24"
        >
          <title>Cursor</title>
          <path d="M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23" />
        </svg>
      )}
      {animated ? <span className="brand-logo-sheen" /> : null}
    </span>
  );
}
