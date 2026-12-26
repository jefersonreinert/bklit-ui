"use client";

import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { useRef, useState } from "react";
import { BrewLogo } from "./brew-logo";
import { createOpening, STILL } from "./brewery-gl";
import { useStage } from "./use-stage";

/** The beer inside the logo: a caramel from the app's beige theme. */
const BEER_TONE = "#b08a63";

interface Palette {
  bg: string;
  ink: string;
  muted: string;
  brand: string;
  tan: string;
  sand: string;
}

const EASE = [0.22, 1, 0.36, 1] as const;

/** A word whose letters rise one after the other. */
export function Letters({ text, delay }: { text: string; delay: number }) {
  return (
    <span aria-hidden="true" className="flex overflow-hidden pt-[0.06em] pr-[0.05em] pb-[0.02em]">
      {[...text].map((l, i) => (
        <motion.span animate={{ y: "0%" }} className="inline-block" initial={{ y: "110%" }} key={`${l}-${i}`} transition={{ duration: 1, delay: delay + i * 0.05, ease: EASE }}>
          {l}
        </motion.span>
      ))}
    </span>
  );
}

/** The opening poster: giant type, the logo in the middle and hops floating around it. */
export function BrewHero({ C, display, beers, gins }: { C: Palette; display: string; beers: number; gins: number }) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const calm = useReducedMotion() ?? false;
  const [flat, setFlat] = useState(false);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start start", "end start"] });
  const left = useTransform(scrollYProgress, [0, 1], ["0%", "-28%"]);
  const right = useTransform(scrollYProgress, [0, 1], ["0%", "28%"]);
  const rise = useTransform(scrollYProgress, [0, 1], ["0%", "-22%"]);
  const fade = useTransform(scrollYProgress, [0, 0.45], [1, 0]);

  useStage(
    canvas,
    createOpening,
    (scene, f) => scene.render({ ...f, time: calm ? STILL : f.time, scroll: scrollYProgress.get() }),
    () => setFlat(true),
    { calm, maxPixels: 4_000_000 }
  );

  const facts = [
    [beers, "house beers"],
    [gins, "gins"],
  ] as const;

  return (
    <section
      className="relative h-[max(100svh,620px)] overflow-hidden [--logo:47svh] md:[--logo:min(70svh,44vw)]"
      id="top"
      ref={section}
      style={{ background: `radial-gradient(ellipse 60% 55% at 50% 58%, ${C.sand}, ${C.bg} 100%)` }}
    >
      <h1 className="sr-only">Brewed right here. The Brew, craft brewery and grill in Sliema, Malta</h1>

      <motion.p
        animate={{ opacity: 1 }}
        className="absolute inset-x-6 top-[max(5.5rem,11svh)] text-center text-[11px] uppercase tracking-[0.3em] md:text-sm md:tracking-[0.4em]"
        initial={{ opacity: 0 }}
        style={{ color: C.brand }}
        transition={{ delay: 0.2 }}
      >
        Craft brewery · Grill · Sliema, Malta
      </motion.p>

      <motion.div
        className={`${display} absolute inset-x-0 top-[max(7.5rem,17svh)] flex justify-center pl-[0.03em] text-[22vw] md:top-[19svh] md:text-[min(calc((88vw-var(--logo)*0.503-5vw)/4.05),40svh)]`}
        style={{ color: C.ink, y: rise }}
      >
        <Letters delay={0.1} text="Bre" />
        {/* On wide screens the word opens up for the logo */}
        <span className="max-md:-ml-[0.09em] md:w-[calc(var(--logo)*0.503+5vw)]" />
        <Letters delay={0.25} text="wed" />
      </motion.div>

      <div
        className={`${display} absolute inset-x-0 top-[calc(max(7.5rem,17svh)+19vw)] flex justify-center gap-[0.22em] text-[13vw] md:top-[54svh] md:justify-between md:px-[max(3rem,5vw)] md:text-[min(10vw,20svh)]`}
        style={{ color: C.brand }}
      >
        <motion.div style={{ x: left }}>
          <Letters delay={0.45} text="Right" />
        </motion.div>
        <motion.div style={{ x: right }}>
          <Letters delay={0.6} text="here." />
        </motion.div>
      </div>

      {flat ? null : <canvas aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" ref={canvas} />}

      <motion.div
        animate={{ opacity: 1, y: 0 }}
        className="pointer-events-none absolute inset-x-0 top-[37%] flex justify-center md:top-[21%]"
        initial={{ opacity: 0, y: 40 }}
        transition={{ duration: 1, delay: 0.3, ease: EASE }}
      >
        <BrewLogo beer={BEER_TONE} className="h-(--logo) w-auto" line={C.brand} />
      </motion.div>

      <motion.div
        className="absolute inset-x-6 bottom-8 flex flex-col items-center gap-5 md:inset-x-[max(3rem,5vw)] md:bottom-10 md:flex-row md:items-end md:justify-between"
        style={{ opacity: fade }}
      >
        <motion.div animate={{ opacity: 1, y: 0 }} className="flex gap-2.5" initial={{ opacity: 0, y: 24 }} transition={{ delay: 1.1, duration: 0.8, ease: EASE }}>
          <a className="rounded-full px-5 py-3.5 font-bold text-sm transition-transform hover:scale-105 md:px-7 md:py-4 md:text-base" href="#beers" style={{ background: C.ink, color: C.bg }}>
            See what's on tap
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
              <dd className={`${display} text-5xl`} style={{ color: C.ink }}>
                {n}
              </dd>
            </div>
          ))}
        </motion.dl>
      </motion.div>
    </section>
  );
}
