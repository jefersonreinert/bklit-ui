"use client";

import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import { type ReactNode, useRef, useState } from "react";
import { BREWERY, createProcess, type Story } from "./brewery-gl";
import { useStage } from "./use-stage";

/** Colours of the site (brew-site.tsx) this section needs. */
interface Palette {
  alt: string;
  ink: string;
  muted: string;
  brand: string;
  tan: string;
  sand: string;
  card: string;
  line: string;
}

const STEPS = [
  { t: "Mill", tag: "Malt", d: "Malted grain drops between two rollers that crack it open, so the water can reach the starch inside." },
  { t: "Mash tun", tag: "Mash", d: "Crushed malt meets hot water. Paddles keep it moving and a steam jacket keeps it warm while starch turns into sugar: sweet wort." },
  { t: "Lauter tun", tag: "Filter", d: "A perforated false bottom holds back the husks. The grain becomes its own filter and clear wort runs out below." },
  { t: "Kettle", tag: "Boil & hop", d: "The wort comes to a rolling boil and the hops go in, for bitterness and aroma. Then it is cooled down fast." },
  { t: "Fermenter", tag: "Ferment", d: "Yeast gets to work, turning sugar into alcohol and bubbles, then settles in the cone at the bottom." },
  { t: "Tap", tag: "Pour", d: "Cold, fresh and with a proper head of foam. The only step left is yours." },
];

interface Telling {
  id: string;
  kicker: string;
  title: ReactNode;
  intro: string;
  steps: { t: string; tag: string; d: string }[];
  story: Story;
}

export function Brewery3D({ C, display }: { C: Palette; display: string }) {
  return (
    <Process3D
      C={C}
      display={display}
      id="brewery"
      intro="Malt, water, hops and yeast. Scroll to follow them through the brewery."
      kicker="How beer is made"
      steps={STEPS}
      story={BREWERY}
      title={
        <>
          Tank <span style={{ color: C.brand }}>to</span> tap
        </>
      }
    />
  );
}

/** A process in 3D that moves as the page scrolls, one station per step. */
export function Process3D({ C, display, id, kicker, title, intro, steps: STEPS, story }: { C: Palette; display: string } & Telling) {
  const LAST = STEPS.length;
  const track = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<(HTMLDivElement | null)[]>([]);
  const calm = useReducedMotion() ?? false;
  const [step, setStep] = useState(0);
  const [flat, setFlat] = useState(false);
  const { scrollYProgress } = useScroll({ target: track, offset: ["start start", "end end"] });
  useMotionValueEvent(scrollYProgress, "change", (p) => setStep(Math.round(p * LAST)));

  const at = useRef(0);
  useStage(
    canvas,
    (el) => createProcess(el, C.alt, story),
    (scene, { time, dt, pointer, pixels }) => {
      const goal = scrollYProgress.get() * LAST;
      at.current = calm || Math.abs(goal - at.current) > 3 ? (calm ? Math.round(goal) : goal) : at.current + (goal - at.current) * (1 - Math.exp(-dt * 7));
      const width = canvas.current?.clientWidth ?? 0;
      scene.render({
        step: Math.min(LAST, Math.max(0, at.current)),
        time: calm ? 2 : time,
        pointer,
        pixels,
        onLabel: (n, x, y, alpha) => {
          const node = labels.current[n];
          if (node) {
            node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
            node.style.opacity = alpha.toFixed(2);
            // Near the right edge the text goes to the other side
            node.dataset.flip = String(x > width - 170);
          }
        },
      });
      return Math.abs(goal - at.current) > 0.004;
    },
    () => setFlat(true),
    { calm }
  );

  const go = (n: number) => {
    const el = track.current;
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top + (n / LAST) * (el.offsetHeight - window.innerHeight), behavior: calm ? "instant" : "smooth" });
    }
  };

  const heading = (
    <>
      <p className="text-sm uppercase tracking-[0.3em]" style={{ color: C.brand }}>
        {kicker}
      </p>
      <h2 className={`${display} mt-4 text-6xl md:text-8xl`} style={{ color: C.ink }}>
        {title}
      </h2>
    </>
  );

  // No WebGL on this device: the same story, as a list
  if (flat) {
    return (
      <section className="px-6 py-28 md:px-12" id={id} style={{ background: C.alt }}>
        <div className="mx-auto max-w-6xl">
          {heading}
          <ol className="mt-14 grid gap-10 md:grid-cols-2">
            {STEPS.map((s, n) => (
              <li key={s.t}>
                <h3 className={`${display} text-4xl`} style={{ color: C.ink }}>
                  <span style={{ color: C.tan }}>0{n + 1}</span> {s.t}
                </h3>
                <p className="mt-3" style={{ color: C.muted }}>
                  {s.d}
                </p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    );
  }

  const current = STEPS[step - 1];
  return (
    <section className="relative" id={id} ref={track} style={{ background: C.alt, height: `${(LAST + 1) * 100}vh` }}>
      <ol className="sr-only">
        {STEPS.map((s) => (
          <li key={s.t}>
            {s.t}: {s.d}
          </li>
        ))}
      </ol>
      <div aria-hidden="true" className="sticky top-0 h-dvh overflow-hidden">
        <canvas className="absolute inset-0 size-full" ref={canvas} />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32" style={{ background: `linear-gradient(transparent, ${C.alt} 75%)` }} />
        {story.labels.map((l, n) => (
          <div
            className="group pointer-events-none absolute top-0 left-0 opacity-0"
            key={`${l.step}-${l.text}`}
            ref={(node) => {
              labels.current[n] = node;
            }}
          >
            <span className="absolute -top-1 -left-1 size-2 rounded-full" style={{ background: C.brand, boxShadow: `0 0 0 4px ${C.sand}99` }} />
            <span className="absolute top-0 left-1 h-px w-8 group-data-[flip=true]:right-1 group-data-[flip=true]:left-auto md:w-14" style={{ background: C.brand }} />
            <span
              className="absolute left-9 group-data-[flip=true]:right-9 group-data-[flip=true]:left-auto -translate-y-1/2 whitespace-nowrap rounded-full border px-2.5 py-1 font-semibold text-[11px] md:left-15 md:group-data-[flip=true]:right-15 md:px-3 md:text-xs"
              style={{ background: C.card, borderColor: C.line, color: C.ink }}
            >
              {l.text}
            </span>
          </div>
        ))}

        <AnimatePresence mode="wait">
          {current ? (
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              className="pointer-events-none absolute inset-x-6 bottom-20 md:inset-x-auto md:top-1/2 md:bottom-auto md:left-[max(3rem,calc(50vw-36rem))] md:w-[26rem]"
              exit={{ opacity: 0, y: -16 }}
              initial={{ opacity: 0, y: 24 }}
              key={current.t}
              transition={{ duration: 0.35 }}
            >
              <div className="md:-translate-y-1/2">
                <p className="flex items-center gap-3 text-sm uppercase tracking-[0.3em]" style={{ color: C.brand }}>
                  <span className={`${display} text-5xl tracking-normal md:text-7xl`} style={{ color: "transparent", WebkitTextStroke: `1.5px ${C.brand}` }}>
                    0{step}
                  </span>
                  {current.tag}
                </p>
                <h3 className={`${display} mt-3 text-5xl md:text-7xl`} style={{ color: C.ink }}>
                  {current.t}
                </h3>
                <p className="mt-4 text-base md:text-lg" style={{ color: C.muted }}>
                  {current.d}
                </p>
              </div>
            </motion.div>
          ) : (
            <motion.div
              animate={{ opacity: 1, y: 0 }}
              className="pointer-events-none absolute inset-x-6 top-28 text-center"
              exit={{ opacity: 0, y: -30 }}
              initial={{ opacity: 0, y: 30 }}
              key="intro"
              transition={{ duration: 0.45 }}
            >
              {heading}
              <p className="mx-auto mt-5 max-w-xl text-base md:text-lg" style={{ color: C.muted }}>
                {intro}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="absolute inset-x-6 bottom-6 mx-auto flex max-w-3xl gap-2">
          {STEPS.map((s, n) => (
            <button className="group flex-1 cursor-pointer pt-2 text-left" key={s.t} onClick={() => go(n + 1)} tabIndex={-1} type="button">
              <span className="block h-1 overflow-hidden rounded-full" style={{ background: C.sand }}>
                <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: step > n ? "100%" : "0%", background: C.brand }} />
              </span>
              <span className="mt-2 hidden font-semibold text-xs md:block" style={{ color: step === n + 1 ? C.ink : C.muted }}>
                {s.t}
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
