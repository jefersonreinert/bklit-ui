"use client";

import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { useRef, useState } from "react";
import { Letters } from "./brew-hero";
import { createOpening, STILL } from "./brewery-gl";
import { RIBS_OPENING } from "./ribs-gl";
import { RibsLogo } from "./ribs-logo";
import { C, DISPLAY } from "./site-kit";
import { useStage } from "./use-stage";

const EASE = [0.22, 1, 0.36, 1] as const;

/** The opening poster: the name, giant type, and an engraved pig trotting in the middle. */
export function RibsHero({ ribs, beers }: { ribs: number; beers: number }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const calm = useReducedMotion() ?? false;
  const [flat, setFlat] = useState(false);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end start"] });
  const left = useTransform(scrollYProgress, [0, 1], ["0%", "-28%"]);
  const right = useTransform(scrollYProgress, [0, 1], ["0%", "28%"]);
  const rise = useTransform(scrollYProgress, [0, 1], ["0%", "-18%"]);
  const fade = useTransform(scrollYProgress, [0, 0.45], [1, 0]);

  useStage(
    canvas,
    (el) => createOpening(el, RIBS_OPENING),
    (scene, f) => scene.render({ ...f, time: calm ? STILL : f.time, scroll: scrollYProgress.get() }),
    () => setFlat(true),
    { calm, maxPixels: 4_000_000 }
  );

  const facts = [
    [12, "hours, low and slow"],
    [ribs, "rib flavours"],
    [beers, "house beers"],
  ] as const;

  return (
    <section
      className="relative h-[max(100svh,620px)] overflow-hidden"
      id="top"
      ref={section}
      style={{ background: `radial-gradient(ellipse 60% 55% at 50% 62%, ${C.sand}, ${C.bg} 100%)` }}
    >
      <h1 className="sr-only">Ribs House by The Brew: pork ribs slow-cooked for 12 hours in Naxxar, Malta</h1>

      <motion.p
        animate={{ opacity: 1 }}
        className="absolute inset-x-6 top-[max(5.5rem,11svh)] text-center text-[11px] uppercase tracking-[0.3em] md:text-sm md:tracking-[0.4em]"
        initial={{ opacity: 0 }}
        style={{ color: C.brand }}
        transition={{ delay: 0.2 }}
      >
        Slow-cooked ribs · Naxxar, Malta
      </motion.p>

      {flat ? null : <canvas aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" ref={canvas} />}

      <motion.div className="pointer-events-none absolute inset-x-0 top-[max(7.5rem,17svh)] flex justify-center" style={{ y: rise }}>
        <motion.div animate={{ opacity: 1, y: 0 }} initial={{ opacity: 0, y: 40 }} transition={{ duration: 1, delay: 0.1, ease: EASE }}>
          <RibsLogo brush={C.brand} className="h-auto w-[88vw] md:w-[min(50vw,84svh)]" name={C.ink} small={C.bg} />
        </motion.div>
      </motion.div>

      <div
        className={`${DISPLAY} absolute inset-x-0 top-[68svh] flex justify-center gap-[0.22em] text-[13.5vw] md:top-[64svh] md:justify-between md:px-[max(3rem,5vw)] md:text-[min(10vw,21svh)]`}
        style={{ color: C.brand }}
      >
        <motion.div style={{ x: left }}>
          <Letters delay={0.45} text={"Low\u00a0&"} />
        </motion.div>
        <motion.div style={{ x: right }}>
          <Letters delay={0.6} text="slow" />
        </motion.div>
      </div>

      <motion.div
        className="absolute inset-x-6 bottom-8 flex flex-col items-center gap-5 md:inset-x-[max(3rem,5vw)] md:bottom-10 md:flex-row md:items-end md:justify-between"
        style={{ opacity: fade }}
      >
        <motion.div animate={{ opacity: 1, y: 0 }} className="flex gap-2.5" initial={{ opacity: 0, y: 24 }} transition={{ delay: 1.1, duration: 0.8, ease: EASE }}>
          <a className="rounded-full px-5 py-3.5 font-bold text-sm transition-transform hover:scale-105 md:px-7 md:py-4 md:text-base" href="#ribs" style={{ background: C.ink, color: C.bg }}>
            See the ribs
          </a>
          <a
            className="rounded-full border px-5 py-3.5 font-bold text-sm transition-transform hover:scale-105 md:px-7 md:py-4 md:text-base"
            href="#kitchen"
            style={{ borderColor: C.tan, background: `${C.bg}cc`, color: C.ink }}
          >
            The menu
          </a>
        </motion.div>
        <motion.dl animate={{ opacity: 1, y: 0 }} className="hidden gap-10 md:flex" initial={{ opacity: 0, y: 24 }} transition={{ delay: 1.25, duration: 0.8, ease: EASE }}>
          {facts.map(([n, label]) => (
            <div className="flex flex-col-reverse" key={label}>
              <dt className="mt-1 text-sm" style={{ color: C.muted }}>
                {label}
              </dt>
              <dd className={`${DISPLAY} text-5xl`} style={{ color: C.ink }}>
                {n}
              </dd>
            </div>
          ))}
        </motion.dl>
      </motion.div>
    </section>
  );
}
