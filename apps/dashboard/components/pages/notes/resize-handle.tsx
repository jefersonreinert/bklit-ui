"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Drag bar on the edge of a desktop column: drag to the width you like,
 * double-click for the default. `side` = which edge of the column it sits
 * on (the panel on the right grows when dragged to the left).
 */
export function ResizeHandle({
  side,
  width,
  min,
  max,
  defaultWidth,
  onWidth,
  label,
}: {
  side: "left" | "right";
  width: number;
  min: number;
  max: number;
  defaultWidth: number;
  /** `done` = released: save it */
  onWidth: (w: number, done: boolean) => void;
  label: string;
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));
  const at = (x: number) => {
    const s = start.current;
    if (!s) {
      return width;
    }
    const dx = x - s.x;
    return clamp(side === "right" ? s.w + dx : s.w - dx);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a draggable separator, not an <hr>
    <div
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemax={max}
      aria-valuemin={min}
      aria-valuenow={width}
      className={cn(
        "group absolute inset-y-0 z-20 hidden w-3 cursor-col-resize touch-none select-none lg:block",
        side === "right" ? "-right-1.5" : "-left-1.5"
      )}
      onDoubleClick={() => onWidth(defaultWidth, true)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 10;
        const dir = side === "right" ? 1 : -1;
        if (e.key === "ArrowRight") {
          onWidth(clamp(width + step * dir), true);
        } else if (e.key === "ArrowLeft") {
          onWidth(clamp(width - step * dir), true);
        }
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: width };
      }}
      onPointerMove={(e) => {
        if (start.current) {
          onWidth(at(e.clientX), false);
        }
      }}
      onPointerUp={(e) => {
        if (start.current) {
          onWidth(at(e.clientX), true);
          start.current = null;
        }
      }}
      role="separator"
      tabIndex={0}
      title={`${label} · arraste · duplo clique = padrão`}
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-foreground/30 group-active:bg-foreground/50" />
    </div>
  );
}
