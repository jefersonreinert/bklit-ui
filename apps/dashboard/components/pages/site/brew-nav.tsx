"use client";

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import { useEffect, useRef, useState } from "react";

interface Palette {
  bg: string;
  ink: string;
  muted: string;
  brand: string;
  tan: string;
  sand: string;
  line: string;
}

const LINKS = [
  ["Beers", "beers", "Everything on tap"],
  ["Brewery", "brewery", "From grain to glass"],
  ["Kitchen", "kitchen", "Ribs, burgers and platters"],
  ["Cocktails", "cocktails", "Signatures and classics"],
  ["Gin", "gin", "The library, by country"],
  ["Visit", "visit", "Find us in Sliema"],
] as const;

const EASE = [0.76, 0, 0.24, 1] as const;

/** Top bar: menu button, the name in the middle, and the full-screen menu. */
export function BrewNav({ C, display, links = LINKS, name = ["The", "Brew"] }: { C: Palette; display: string; links?: readonly (readonly [label: string, id: string, note: string])[]; name?: readonly [string, string] }) {
  const [open, setOpen] = useState(false);
  const [solid, setSolid] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, "change", (y) => setSolid(y > 80));

  useEffect(() => {
    if (!open) {
      return;
    }
    const root = document.documentElement;
    root.style.overflow = "hidden";
    panel.current?.querySelector("a")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
      if (e.key === "Tab") {
        // Keep the keyboard inside the menu: its links and the button
        const stops = [button.current, ...(panel.current?.querySelectorAll("a") ?? [])].filter((n) => n !== null);
        const at = stops.indexOf(document.activeElement as HTMLAnchorElement);
        e.preventDefault();
        stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const go = (id: string) => {
    setOpen(false);
    // After the page can scroll again
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "instant" }), 60);
  };

  return (
    <>
      <header
        className="fixed inset-x-0 top-0 z-50 transition-colors duration-300"
        style={{ background: solid && !open ? `${C.bg}f5` : "transparent" }}
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 py-3.5 md:px-[max(3rem,5vw)]">
          <button
            aria-controls="brew-menu"
            aria-expanded={open}
            className="flex cursor-pointer items-center gap-3 justify-self-start rounded-full border py-2.5 pr-5 pl-4 font-bold text-sm transition-transform hover:scale-105"
            onClick={() => setOpen((o) => !o)}
            ref={button}
            style={{ background: `${C.bg}d9`, borderColor: C.tan, color: C.ink }}
            type="button"
          >
            <span aria-hidden="true" className="relative block h-2.5 w-5">
              <span className={`absolute inset-x-0 h-0.5 rounded-full transition-all duration-300 ${open ? "top-1 rotate-45" : "top-0"}`} style={{ background: C.ink }} />
              <span className={`absolute inset-x-0 h-0.5 rounded-full transition-all duration-300 ${open ? "top-1 -rotate-45" : "top-2"}`} style={{ background: C.ink }} />
            </span>
            {open ? "Close" : "Menu"}
          </button>
          <button aria-label={`${name.join(" ")}, back to top`} className={`${display} cursor-pointer ${name.join("").length > 7 ? "text-lg" : "text-2xl"} md:text-3xl`} onClick={() => go("top")} style={{ color: C.ink }} type="button">
            {name[0]}<span style={{ color: C.brand }}>{name[1]}</span>
          </button>
          <button
            className="cursor-pointer justify-self-end rounded-full px-5 py-2.5 font-bold text-sm transition-transform hover:scale-105"
            onClick={() => go("visit")}
            style={{ background: C.ink, color: C.bg }}
            type="button"
          >
            Find us
          </button>
        </div>
      </header>

      <AnimatePresence>
        {open ? (
          <motion.div
            animate={{ clipPath: "inset(0% 0% 0% 0%)" }}
            aria-label="Menu"
            aria-modal="true"
            className="fixed inset-0 z-40 flex flex-col overflow-y-auto px-6 pt-24 pb-8 md:px-[max(3rem,5vw)]"
            exit={{ clipPath: "inset(0% 0% 100% 0%)" }}
            id="brew-menu"
            initial={{ clipPath: "inset(0% 0% 100% 0%)" }}
            ref={panel}
            role="dialog"
            style={{ background: C.sand }}
            transition={{ duration: 0.65, ease: EASE }}
          >
            <nav className="my-auto">
              <ul>
                {links.map(([label, id, note], i) => (
                  <li className="overflow-hidden border-b" key={id} style={{ borderColor: `${C.brand}40` }}>
                    <motion.a
                      animate={{ y: "0%" }}
                      className="group flex items-center gap-4 py-2 outline-none md:gap-8 md:py-[1.1svh]"
                      exit={{ y: "100%" }}
                      href={`#${id}`}
                      initial={{ y: "110%" }}
                      onClick={(e) => {
                        e.preventDefault();
                        go(id);
                      }}
                      style={{ color: C.ink }}
                      transition={{ duration: 0.7, delay: 0.18 + i * 0.05, ease: [0.22, 1, 0.36, 1] }}
                    >
                      <span className="w-7 font-semibold text-sm tabular-nums" style={{ color: C.brand }}>
                        0{i + 1}
                      </span>
                      <span
                        className={`${display} text-[min(13vw,9.5svh)] transition-transform duration-300 group-hover:translate-x-4 group-hover:text-[#6b4a35] group-focus-visible:translate-x-4 group-focus-visible:text-[#6b4a35]`}
                      >
                        {label}
                      </span>
                      <span className="ml-auto hidden text-base opacity-70 md:block">{note}</span>
                    </motion.a>
                  </li>
                ))}
              </ul>
            </nav>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
