"use client";

import {
  motion,
  useAnimationFrame,
  useMotionValue,
  useTransform,
} from "motion/react";
import { type PointerEvent, type ReactNode, useRef } from "react";
import { SymbolIcon } from "./symbol-icon";

/**
 * 3D coin of the IA tab: the asset's logo covering both faces, a thin
 * metallic rim and thick edge in the theme's dashboard colour. Turns
 * slowly, fast while Claude is researching, and can be spun with a finger.
 */

const SIZE = 168;
const EDGE = 14;
const SLICES = 14;
const IDLE = 28;
const BUSY = 300;

const metal =
  "radial-gradient(circle at 32% 26%, color-mix(in oklab, var(--kpi-1) 35%, white) 0%, var(--kpi-1) 55%, color-mix(in oklab, var(--kpi-1) 70%, black) 100%)";
const edge = "color-mix(in oklab, var(--kpi-1) 75%, black)";

/** Rim width: the metal ring around the logo. */
const RIM = 7;

function Face({ back, children }: { back?: boolean; children: ReactNode }) {
  return (
    <div
      className="absolute inset-0 rounded-full"
      style={{
        background: metal,
        backfaceVisibility: "hidden",
        transform: `${back ? "rotateY(180deg) " : ""}translateZ(${EDGE / 2}px)`,
        boxShadow:
          "inset 0 0 0 2px color-mix(in oklab, var(--kpi-1) 30%, white), inset 0 -6px 14px rgb(0 0 0 / 0.25)",
      }}
    >
      {/* The logo covers the whole face inside the rim */}
      <div
        className="absolute overflow-hidden rounded-full bg-white"
        style={{
          inset: RIM,
          boxShadow:
            "0 0 0 1.5px color-mix(in oklab, var(--kpi-1) 60%, black), inset 0 2px 6px rgb(0 0 0 / 0.25)",
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function AiCoin({
  symbol,
  label,
  busy,
}: {
  symbol: string;
  label: string;
  busy: boolean;
}) {
  const angle = useMotionValue(0);
  const speed = useRef(IDLE);
  const drag = useRef<{ x: number; t: number } | null>(null);

  useAnimationFrame((_, delta) => {
    if (drag.current) {
      return;
    }
    const target = busy ? BUSY : IDLE;
    // Ease toward the target speed (spins down after a flick)
    speed.current += (target - speed.current) * Math.min(1, delta / 600);
    angle.set(angle.get() + (speed.current * delta) / 1000);
  });

  const shine = useTransform(angle, (a) => {
    const p = ((((a % 360) + 360) % 360) / 360) * 200 - 50;
    return `linear-gradient(115deg, transparent ${p - 25}%, rgb(255 255 255 / 0.35) ${p}%, transparent ${p + 25}%)`;
  });

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, t: performance.now() };
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) {
      return;
    }
    const now = performance.now();
    const dx = e.clientX - d.x;
    angle.set(angle.get() + dx * 0.9);
    speed.current = ((dx * 0.9) / Math.max(1, now - d.t)) * 1000;
    drag.current = { x: e.clientX, t: now };
  };
  const onUp = () => {
    drag.current = null;
  };

  return (
    <div
      aria-label={`Moeda de ${label}`}
      className="mx-auto cursor-grab touch-none select-none active:cursor-grabbing"
      onPointerCancel={onUp}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      role="img"
      style={{ width: SIZE, height: SIZE + 26, perspective: 900 }}
    >
      <motion.div
        className="relative"
        style={{
          width: SIZE,
          height: SIZE,
          transformStyle: "preserve-3d",
          rotateY: angle,
          rotateX: 8,
        }}
      >
        {/* Edge: stacked discs give the coin its thickness */}
        {Array.from({ length: SLICES }, (_, i) => {
          const z = -EDGE / 2 + (i * EDGE) / (SLICES - 1);
          return (
            <div
              className="absolute inset-0 rounded-full"
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed slices
              key={i}
              style={{
                background: edge,
                transform: `translateZ(${z}px)`,
                boxShadow: "inset 0 0 0 2px rgb(255 255 255 / 0.08)",
              }}
            />
          );
        })}
        <Face>
          <SymbolIcon
            className="size-full text-5xl ring-0"
            label={label}
            symbol={symbol}
          />
          <motion.div
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ background: shine }}
          />
        </Face>
        <Face back>
          <SymbolIcon
            className="size-full text-5xl ring-0"
            label={label}
            symbol={symbol}
          />
          <motion.div
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{ background: shine }}
          />
        </Face>
      </motion.div>
      {/* Floor shadow */}
      <div
        className="mx-auto mt-3 h-3 w-28 rounded-[50%] blur-md"
        style={{ background: "rgb(0 0 0 / 0.25)" }}
      />
    </div>
  );
}
