"use client";

import { useState } from "react";
import { BASE_PATH } from "@/lib/use-connectors";
import { Icon } from "@/lib/icons";
import { cn } from "@/lib/utils";

/** Bars with a public website: where it lives and what to say about it. */
export const SITES: Record<string, { path: string; title: string; note: string }> = {
  "the-brew": {
    path: "/site/",
    title: "Website do The Brew",
    note: "Novo site da cervejaria. Cardápio, cervejas, coquetéis e preços vêm do POS e atualizam sozinhos.",
  },
  "ribs-house": {
    path: "/site/ribs-house/",
    title: "Website do Ribs House",
    note: "Novo site das costelas. Sabores, cardápio, bebidas e preços vêm do POS e atualizam sozinhos.",
  },
};

/**
 * Dashboard tab "Website": the bar's new public site, previewed live as
 * a desktop or a phone, with the link to open or share it.
 */
export function WebsiteView({ bar }: { bar: string }) {
  const site = SITES[bar];
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [key, setKey] = useState(0);
  const path = `${BASE_PATH}${site?.path ?? ""}`;
  const url = typeof window === "undefined" ? path : `${window.location.origin}${path}`;
  const [copied, setCopied] = useState(false);
  if (!site) {
    return null;
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4">
        <div>
          <h2 className="font-semibold text-lg">{site.title}</h2>
          <p className="text-muted-foreground text-sm">
            {site.note}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-full border p-1">
            {(["desktop", "phone"] as const).map((d) => (
              <button
                className={cn("rounded-full px-3 py-1.5 text-sm", device === d ? "bg-foreground text-background" : "text-muted-foreground")}
                key={d}
                onClick={() => setDevice(d)}
                type="button"
              >
                {d === "desktop" ? "Computador" : "Celular"}
              </button>
            ))}
          </div>
          <button className="rounded-full border px-3 py-1.5 text-sm" onClick={() => setKey((k) => k + 1)} type="button">
            Recarregar
          </button>
          <button
            className="rounded-full border px-3 py-1.5 text-sm"
            onClick={() => {
              navigator.clipboard?.writeText(url).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            type="button"
          >
            {copied ? "Link copiado" : "Copiar link"}
          </button>
          <a className="flex items-center gap-1.5 rounded-full bg-foreground px-4 py-1.5 text-background text-sm" href={path} rel="noopener" target="_blank">
            <Icon className="size-4" name="IconArrowUpRight" />
            Abrir site
          </a>
        </div>
      </div>
      <div className="flex justify-center rounded-2xl border bg-muted/40 p-4">
        <div
          className={cn(
            "overflow-hidden bg-[#f0eee6] shadow-xl transition-all duration-500",
            device === "desktop" ? "h-[78vh] w-full rounded-xl" : "h-[780px] w-[390px] rounded-[44px] border-[10px] border-[#d4c0a8]"
          )}
        >
          <iframe className="size-full" key={key} src={path} title={site.title} />
        </div>
      </div>
    </div>
  );
}
