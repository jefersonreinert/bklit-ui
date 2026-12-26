"use client";

import { type RefObject, useEffect, useRef } from "react";

export interface StageFrame {
  /** Seconds of motion so far; stands still when `calm`. */
  time: number;
  dt: number;
  pointer: [number, number];
  /** Most pixels to draw; goes down on slower devices. */
  pixels: number;
}

/**
 * Runs a WebGL scene on a canvas: draws only while it is on screen,
 * follows the mouse, and trades sharpness for smoothness on slow devices.
 * `onFail` is called when the device cannot show it.
 */
export function useStage<S extends { destroy: () => void }>(
  canvas: RefObject<HTMLCanvasElement | null>,
  make: (el: HTMLCanvasElement) => S | null,
  draw: (scene: S, frame: StageFrame) => void,
  onFail: () => void,
  { calm, maxPixels }: { calm: boolean; maxPixels: number }
) {
  const latest = useRef({ make, draw, onFail });
  useEffect(() => {
    latest.current = { make, draw, onFail };
  });

  useEffect(() => {
    const el = canvas.current;
    if (!el) {
      return;
    }
    let scene: S | null = null;
    try {
      scene = latest.current.make(el);
    } catch (error) {
      console.error(error);
    }
    if (!scene) {
      latest.current.onFail();
      return;
    }
    const live = scene;
    const lost = (e: Event) => {
      e.preventDefault();
      latest.current.onFail();
    };
    const goal: [number, number] = [0, 0];
    const pointer: [number, number] = [0, 0];
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        goal[0] = (e.clientX / window.innerWidth) * 2 - 1;
        goal[1] = (e.clientY / window.innerHeight) * 2 - 1;
      }
    };
    let pixels = maxPixels;
    let frames = 0;
    let spent = 0;
    let time = 0;
    let last = 0;
    let raf = 0;
    const tick = (now: number) => {
      const gap = last ? now - last : 16;
      last = now;
      // A long gap is a hidden tab, not a slow device
      if (gap < 250) {
        frames++;
        spent += gap;
      }
      if (frames === 30) {
        if (spent / frames > 21 && pixels > maxPixels * 0.3) {
          pixels *= 0.72;
        }
        frames = 0;
        spent = 0;
      }
      const dt = Math.min(0.05, gap / 1000);
      if (!calm) {
        time += dt;
        const ease = 1 - Math.exp(-dt * 3.5);
        pointer[0] += (goal[0] - pointer[0]) * ease;
        pointer[1] += (goal[1] - pointer[1]) * ease;
      }
      latest.current.draw(live, { time, dt, pointer, pixels });
      raf = requestAnimationFrame(tick);
    };
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      last = 0;
      if (entry?.isIntersecting) {
        raf = requestAnimationFrame(tick);
      }
    });
    seen.observe(el);
    el.addEventListener("webglcontextlost", lost);
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
      el.removeEventListener("webglcontextlost", lost);
      window.removeEventListener("pointermove", onMove);
      live.destroy();
    };
  }, [canvas, calm, maxPixels]);
}
