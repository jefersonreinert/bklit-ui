"use client";

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "@/lib/icons";
import { cn } from "@/lib/utils";

/**
 * Floating menus of the chart (TradingView style): the right-click menus of
 * the chart and of a drawing, and the dropdowns of the top bar. Plus small
 * toasts and the chart snapshot (PNG).
 */

export type MenuEntry =
  | {
      kind?: "item";
      label: string;
      icon?: IconName | ReactNode;
      /** Keyboard shortcut or value shown on the right */
      hint?: string;
      onClick?: () => void;
      disabled?: boolean;
      danger?: boolean;
      checked?: boolean;
      submenu?: MenuEntry[];
      /** Keep the menu open after the click (toggles) */
      keepOpen?: boolean;
    }
  | { kind: "sep" }
  | { kind: "label"; label: string }
  | { kind: "custom"; node: ReactNode };

type Where = { x: number; y: number } | { rect: DOMRect; align?: "start" | "end" };

const MENU_W = 248;

function useClamp(where: Where, width: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left: number;
    let top: number;
    if ("rect" in where) {
      left = where.align === "end" ? where.rect.right - width : where.rect.left;
      top = where.rect.bottom + 4;
      if (top + h > vh - 8) {
        top = Math.max(8, where.rect.top - h - 4);
      }
    } else {
      left = where.x;
      top = where.y;
      if (top + h > vh - 8) {
        top = Math.max(8, top - h);
      }
    }
    left = Math.min(Math.max(8, left), vw - width - 8);
    top = Math.min(Math.max(8, top), Math.max(8, vh - h - 8));
    setPos({ left, top });
  }, [where, width]);
  return { ref, pos };
}

export function FloatingMenu({
  where,
  entries,
  onClose,
  width = MENU_W,
  header,
  className,
}: {
  where: Where;
  entries: MenuEntry[];
  onClose: () => void;
  width?: number;
  header?: ReactNode;
  className?: string;
}) {
  const { ref, pos } = useClamp(where, width);
  const [sub, setSub] = useState<{ i: number; rect: DOMRect } | null>(null);
  const subRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || subRef.current?.contains(t)) {
        return;
      }
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const blur = () => onClose();
    // Next tick: the right click that opened the menu must not close it
    const t = setTimeout(() => {
      window.addEventListener("pointerdown", down, true);
      window.addEventListener("keydown", key, true);
      window.addEventListener("resize", blur);
      window.addEventListener("blur", blur);
    }, 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", blur);
      window.removeEventListener("blur", blur);
    };
  }, [onClose, ref]);

  const subEntries =
    sub !== null ? (entries[sub.i] as { submenu?: MenuEntry[] }).submenu : undefined;

  return createPortal(
    <>
      <div
        className={cn(
          "chart-menu fixed z-[300] max-h-[min(80vh,640px)] overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground text-[13px] shadow-[0_16px_48px_rgba(0,0,0,0.28)]",
          !pos && "invisible",
          className
        )}
        onContextMenu={(e) => e.preventDefault()}
        ref={ref}
        role="menu"
        style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width }}
      >
        {header}
        {entries.map((e, i) => (
          <Entry
            entry={e}
            // biome-ignore lint/suspicious/noArrayIndexKey: static menu
            key={i}
            onClose={onClose}
            onHover={(rect) =>
              setSub(
                e.kind !== "sep" &&
                  e.kind !== "label" &&
                  e.kind !== "custom" &&
                  e.submenu &&
                  rect
                  ? { i, rect }
                  : null
              )
            }
            open={sub?.i === i}
          />
        ))}
      </div>
      {sub && subEntries ? (
        <div ref={subRef}>
          <SubMenu
            entries={subEntries}
            onClose={onClose}
            rect={sub.rect}
            width={width}
          />
        </div>
      ) : null}
    </>,
    document.body
  );
}

function SubMenu({
  rect,
  entries,
  onClose,
  width,
}: {
  rect: DOMRect;
  entries: MenuEntry[];
  onClose: () => void;
  width: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    const right = rect.right + 4 + width < window.innerWidth;
    setPos({
      left: right ? rect.right + 2 : rect.left - width - 2,
      top: Math.min(rect.top - 5, window.innerHeight - h - 8),
    });
  }, [rect, width]);
  return (
    <div
      className={cn(
        "chart-menu fixed z-[301] max-h-[70vh] overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground text-[13px] shadow-[0_16px_48px_rgba(0,0,0,0.28)]",
        !pos && "invisible"
      )}
      ref={ref}
      role="menu"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width }}
    >
      {entries.map((e, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static menu
        <Entry entry={e} key={i} onClose={onClose} onHover={() => undefined} open={false} />
      ))}
    </div>
  );
}

function Entry({
  entry,
  onClose,
  onHover,
  open,
}: {
  entry: MenuEntry;
  onClose: () => void;
  onHover: (rect: DOMRect | null) => void;
  open: boolean;
}) {
  if (entry.kind === "sep") {
    return <div className="mx-2 my-1 h-px bg-border" />;
  }
  if (entry.kind === "label") {
    return (
      <div className="px-2.5 pt-2 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {entry.label}
      </div>
    );
  }
  if (entry.kind === "custom") {
    return <>{entry.node}</>;
  }
  const icon =
    typeof entry.icon === "string" ? (
      <Icon className="size-4" name={entry.icon as IconName} />
    ) : (
      entry.icon
    );
  return (
    <button
      className={cn(
        "flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors hover:bg-foreground/[0.07] disabled:pointer-events-none disabled:opacity-40",
        entry.danger && "text-destructive",
        open && "bg-foreground/[0.07]"
      )}
      disabled={entry.disabled}
      onClick={() => {
        if (entry.submenu) {
          return;
        }
        entry.onClick?.();
        if (!entry.keepOpen) {
          onClose();
        }
      }}
      onPointerEnter={(e) => onHover(e.currentTarget.getBoundingClientRect())}
      role="menuitem"
      type="button"
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4">
        {entry.checked === undefined ? icon : entry.checked ? <Icon className="size-4 text-foreground" name="IconCheckmark2" /> : icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      {entry.hint ? (
        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
          {entry.hint}
        </span>
      ) : null}
      {entry.submenu ? (
        <Icon className="size-3.5 shrink-0 rotate-180 text-muted-foreground" name="IconChevronLeft" />
      ) : null}
    </button>
  );
}

/* --------------------------------- Toasts -------------------------------- */

interface Toast {
  id: number;
  text: string;
  tone: "info" | "ok" | "warn";
  action?: { label: string; onClick: () => void };
}

let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
let toastId = 0;

export function toast(
  text: string,
  tone: Toast["tone"] = "info",
  action?: Toast["action"],
  ms = 3200
) {
  const t: Toast = { id: ++toastId, text, tone, action };
  toasts = [...toasts.slice(-3), t];
  for (const l of toastListeners) {
    l();
  }
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    for (const l of toastListeners) {
      l();
    }
  }, ms);
}

const useToasts = () =>
  useSyncExternalStore(
    (l) => {
      toastListeners.add(l);
      return () => toastListeners.delete(l);
    },
    () => toasts,
    () => toasts
  );

export function ChartToasts() {
  const list = useToasts();
  if (list.length === 0) {
    return null;
  }
  return createPortal(
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-[310] flex -translate-x-1/2 flex-col items-center gap-2">
      {list.map((t) => (
        <div
          className="chart-menu pointer-events-auto flex items-center gap-3 rounded-full border bg-popover py-2 pr-2 pl-4 text-[13px] text-popover-foreground shadow-[0_12px_32px_rgba(0,0,0,0.25)] animate-in fade-in slide-in-from-bottom-2"
          key={t.id}
        >
          <span
            className={cn(
              "size-2 shrink-0 rounded-full",
              t.tone === "ok" && "bg-emerald-500",
              t.tone === "warn" && "bg-amber-500",
              t.tone === "info" && "bg-foreground/40"
            )}
          />
          <span className="max-w-[60vw] truncate">{t.text}</span>
          {t.action ? (
            <button
              className="rounded-full bg-foreground px-3 py-1 font-medium text-[12px] text-background"
              onClick={t.action.onClick}
              type="button"
            >
              {t.action.label}
            </button>
          ) : (
            <span className="w-1" />
          )}
        </div>
      ))}
    </div>,
    document.body
  );
}

/* ----------------------------- Chart snapshot ---------------------------- */

const STYLE_PROPS = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-opacity",
  "opacity",
  "font-size",
  "font-family",
  "font-weight",
  "visibility",
  "display",
];

/** The chart (largest SVG in `box`) as a PNG, with a title line on top. */
export async function chartSnapshot(box: HTMLElement, title: string) {
  const svgs = [...box.querySelectorAll("svg")].filter(
    (s) => s.getBoundingClientRect().width > 200
  );
  const svg = svgs.sort(
    (a, b) =>
      b.getBoundingClientRect().width * b.getBoundingClientRect().height -
      a.getBoundingClientRect().width * a.getBoundingClientRect().height
  )[0];
  if (!svg) {
    throw new Error("Gráfico não encontrado");
  }
  const { width, height } = svg.getBoundingClientRect();
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // Inline the computed styles: CSS variables don't survive outside the page
  const src = [svg, ...svg.querySelectorAll("*")];
  const dst = [clone, ...clone.querySelectorAll("*")];
  src.forEach((el, i) => {
    const target = dst[i] as SVGElement | undefined;
    if (!target) {
      return;
    }
    const cs = getComputedStyle(el);
    for (const p of STYLE_PROPS) {
      const v = cs.getPropertyValue(p);
      if (v) {
        target.style.setProperty(p, v);
      }
    }
  });
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const data = new XMLSerializer().serializeToString(clone);
  const img = new Image();
  const url = URL.createObjectURL(
    new Blob([data], { type: "image/svg+xml;charset=utf-8" })
  );
  await new Promise<void>((ok, fail) => {
    img.onload = () => ok();
    img.onerror = () => fail(new Error("Falha ao desenhar o gráfico"));
    img.src = url;
  });
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const head = 34;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round((height + head) * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas indisponível");
  }
  ctx.scale(scale, scale);
  // Background: the chart's own, else the page's
  let bg = getComputedStyle(box).backgroundColor;
  if (!bg || bg === "rgba(0, 0, 0, 0)" || bg === "transparent") {
    bg = getComputedStyle(document.body).backgroundColor || "#ffffff";
  }
  const fg = getComputedStyle(document.body).color || "#111";
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height + head);
  ctx.fillStyle = fg;
  ctx.font = "600 13px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(title, 12, 21);
  ctx.globalAlpha = 0.55;
  ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
  const stamp = new Date().toLocaleString("pt-BR");
  ctx.fillText(stamp, width - ctx.measureText(stamp).width - 12, 21);
  ctx.globalAlpha = 1;
  ctx.drawImage(img, 0, head, width, height);
  URL.revokeObjectURL(url);
  return await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Falha ao gerar PNG"))), "image/png")
  );
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyBlob(blob: Blob) {
  await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
}
