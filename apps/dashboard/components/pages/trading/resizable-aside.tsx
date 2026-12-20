"use client";

import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";

const KEY = "casa-brasa.watchlist-width";
const MIN = 220;
const MAX = 640;
const DEFAULT = 288;
const STEP = 16;

const clamp = (w: number) => Math.min(MAX, Math.max(MIN, Math.round(w)));

/**
 * Right-hand side panel with a vertical bar on its left edge: drag it to
 * change the width (saved on this device), double-click to reset.
 */
export function ResizableAside({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const [width, setWidth] = useState(DEFAULT);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; w: number } | null>(null);

  useEffect(() => {
    const saved = Number(localStorage.getItem(KEY));
    if (saved) {
      setWidth(clamp(saved));
    }
  }, []);

  const save = (w: number) => {
    try {
      localStorage.setItem(KEY, String(w));
    } catch {
      // private mode: only for this visit
    }
  };

  const set = (w: number) => {
    const next = clamp(w);
    setWidth(next);
    save(next);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, w: width };
    setDragging(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current) {
      setWidth(clamp(start.current.w + start.current.x - e.clientX));
    }
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) {
      return;
    }
    e.currentTarget.releasePointerCapture(e.pointerId);
    start.current = null;
    setDragging(false);
    setWidth((w) => {
      save(w);
      return w;
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      set(width + STEP);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      set(width - STEP);
    }
  };

  return (
    <aside
      className={cn("relative", className)}
      style={{ width: `${width}px` }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be dragged */}
      <div
        aria-label="Redimensionar watchlist"
        aria-orientation="vertical"
        aria-valuemax={MAX}
        aria-valuemin={MIN}
        aria-valuenow={width}
        className="group absolute inset-y-0 -left-1 z-20 flex w-2 cursor-col-resize touch-none justify-center outline-none"
        onDoubleClick={() => set(DEFAULT)}
        onKeyDown={onKeyDown}
        onPointerCancel={onPointerUp}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        role="separator"
        tabIndex={0}
        title="Arraste para ajustar · duplo clique para o tamanho padrão"
      >
        <span
          className={cn(
            "h-full w-px bg-transparent transition-[background-color,width] group-hover:w-0.5 group-hover:bg-foreground/50 group-focus-visible:w-0.5 group-focus-visible:bg-foreground/50",
            dragging && "w-0.5 bg-foreground"
          )}
        />
      </div>
      {dragging ? (
        // Keeps the col-resize cursor and stops the chart from grabbing
        // the pointer while the bar is dragged
        <div className="fixed inset-0 z-[60] cursor-col-resize" />
      ) : null}
      {children}
    </aside>
  );
}
