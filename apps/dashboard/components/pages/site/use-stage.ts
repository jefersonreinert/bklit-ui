"use client";

import { type RefObject, useEffect, useRef } from "react";

export interface StageFrame {
  /** Seconds of motion so far; stands still when `calm`. */
  time: number;
  dt: number;
  pointer: [number, number];
  /** Most pixels to draw. */
  pixels: number;
}

/** As many pixels as a 4K screen has. */
const FULL = 8_300_000;
/** Frames measured before deciding. */
const WINDOW = 24;

/**
 * Finds how many pixels a device can draw in time. It never goes far below
 * the screen's own sharpness, and climbs back once there is room again:
 * one slow moment must not leave the picture blurred for good.
 */
class Sharpness {
  private share = 1;
  private top = 1;
  private frames = 0;
  private spent = 0;
  private calm = 0;
  constructor(
    /** Slowest frame wanted, in ms. */
    private readonly limit: number,
    /** Smallest part of the pixels to draw. */
    private readonly least: number
  ) {}
  pixels(full: number) {
    return full * this.share;
  }
  /** Starts measuring again, after a change of pace. */
  reset() {
    this.frames = -4;
    this.spent = 0;
  }
  add(gap: number) {
    this.frames++;
    if (this.frames > 0) {
      this.spent += gap;
    }
    if (this.frames < WINDOW) {
      return;
    }
    const slow = this.spent / WINDOW > this.limit;
    if (slow) {
      this.top = Math.max(this.least, this.share * 0.92);
      this.share = Math.max(this.least, this.share * 0.8);
      this.calm = 0;
    } else {
      this.calm++;
      if (this.calm % 4 === 0) {
        this.share = Math.min(this.top, this.share * 1.15);
      }
      // Whatever was slowing it down may be over
      if (this.calm % 40 === 0) {
        this.top = 1;
      }
    }
    this.reset();
  }
}

/**
 * Runs a WebGL scene on a canvas: draws only while it is on screen,
 * and follows the mouse. Every pixel of the screen is drawn while the
 * scene rests; when `draw` says it is moving, a slow device may draw fewer.
 * `onFail` is called when the device cannot show it.
 */
export function useStage<S extends { destroy: () => void }>(
  canvas: RefObject<HTMLCanvasElement | null>,
  make: (el: HTMLCanvasElement) => S | null,
  draw: (scene: S, frame: StageFrame) => boolean | void,
  onFail: () => void,
  { calm }: { calm: boolean }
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
    const rest = new Sharpness(38, 0.6);
    const quick = new Sharpness(23, 0.4);
    let moving = false;
    let movedAt = -1e9;
    let time = 0;
    let last = 0;
    let raf = 0;
    const tick = (now: number) => {
      const gap = last ? now - last : 16;
      last = now;
      // A long gap is a hidden tab, not a slow device
      if (gap < 250) {
        (moving ? quick : rest).add(gap);
      }
      const dt = Math.min(0.05, gap / 1000);
      if (!calm) {
        time += dt;
        const ease = 1 - Math.exp(-dt * 3.5);
        pointer[0] += (goal[0] - pointer[0]) * ease;
        pointer[1] += (goal[1] - pointer[1]) * ease;
      }
      const dpr = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
      const full = Math.min(FULL, el.clientWidth * el.clientHeight * dpr * dpr);
      if (latest.current.draw(live, { time, dt, pointer, pixels: (moving ? quick : rest).pixels(full) })) {
        movedAt = now;
      }
      const goes = now - movedAt < 160;
      if (goes !== moving) {
        moving = goes;
        (moving ? quick : rest).reset();
      }
      raf = requestAnimationFrame(tick);
    };
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      last = 0;
      rest.reset();
      quick.reset();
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
  }, [canvas, calm]);
}
