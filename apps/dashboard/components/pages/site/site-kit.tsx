"use client";

import { ConvexHttpClient } from "convex/browser";
import type { FunctionReturnType } from "convex/server";
import { AnimatePresence, MotionConfig, motion, useInView, useMotionValue, useSpring } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";

/** What the bars' public websites share: the live menu, colours, type and moving pieces. */

export type Menu = NonNullable<FunctionReturnType<typeof api.site.menu>>;
export type Product = Menu["products"][number];

/** The app's beige theme (app/globals.css, .beige). Amber lives only in the beer. */
export const C = {
  bg: "#f0eee6",
  alt: "#e8e6dc",
  card: "#faf9f4",
  line: "#d9d5c7",
  ink: "#141413",
  muted: "#5f5e57",
  brand: "#6b4a35",
  tan: "#b89c82",
  sand: "#d4c0a8",
  beer: "#eda323",
  beerLight: "#ffcf5a",
  foam: "#fffdf7",
};

export const DISPLAY = "font-[family-name:var(--font-geist-sans)] font-black uppercase tracking-[-0.04em] leading-[0.85]";

export const eur = (n: number) =>
  `€${n.toFixed(2).replace(/\.00$/, "")}`;

/** Beer colour from its style, for the drawn glass. */
function beerColor(name: string) {
  const s = name.toLowerCase();
  if (s.includes("stout")) return { liquid: "#2a160b", head: "#d9b98c", haze: false };
  if (s.includes("dunkel")) return { liquid: "#5a2a10", head: "#e8cfa6", haze: false };
  if (s.includes("sour") || s.includes("strawberry")) return { liquid: "#d9425b", head: "#fbd9df", haze: true };
  if (s.includes("hefe") || s.includes("weiz")) return { liquid: "#f0b63c", head: "#fff6e2", haze: true };
  if (s.includes("shandy")) return { liquid: "#f7d76a", head: "#fffaf0", haze: true };
  if (s.includes("golden")) return { liquid: "#f4a91f", head: "#fff3d6", haze: false };
  if (s.includes("brut")) return { liquid: "#f9d977", head: "#ffffff", haze: false };
  if (s.includes("ipa") || s.includes("apa")) return { liquid: "#e88f1a", head: "#fff1d0", haze: true };
  return { liquid: "#f4b52a", head: "#fff8e6", haze: false };
}

/** "5.2% ABV · 35 IBU · Crisp German-style lager" → parts. */
function beerFacts(p: Product) {
  const abv = p.abv ?? Number(p.description.match(/([\d.]+)%\s*ABV/i)?.[1] ?? Number.NaN);
  const ibu = Number(p.description.match(/(\d+)\s*IBU/i)?.[1] ?? Number.NaN);
  const note = p.description.split("·").pop()?.trim() ?? "";
  return { abv: Number.isFinite(abv) ? abv : null, ibu: Number.isFinite(ibu) ? ibu : null, note: /ABV|IBU/.test(note) ? "" : note };
}

export function useMenu(company: string) {
  const [menu, setMenu] = useState<Menu | null | undefined>(undefined);
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) {
      setMenu(null);
      return;
    }
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const client = new ConvexHttpClient(url);
    // A busy server can miss one request: keep trying before giving up
    const load = (tries: number) => {
      client
        .query(api.site.menu, { company })
        .then((m) => {
          if (!gone) {
            setMenu(m);
          }
        })
        .catch(() => {
          if (gone) {
            return;
          }
          if (tries >= 6) {
            setMenu(null);
            return;
          }
          timer = setTimeout(() => load(tries + 1), 600 * tries);
        });
    };
    load(1);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [company]);
  return menu;
}

export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 40 }}
      transition={{ duration: 0.8, delay, ease: [0.22, 1, 0.36, 1] }}
      viewport={{ once: true, margin: "-80px" }}
      whileInView={{ opacity: 1, y: 0 }}
    >
      {children}
    </motion.div>
  );
}

/** A beer glass card: fills when it scrolls into view, tilts on hover. */
export function BeerCard({ p, i }: { p: Product; i: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-60px" });
  const showing = useInView(ref);
  const col = beerColor(p.name);
  const f = beerFacts(p);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 200, damping: 20 });
  const sry = useSpring(ry, { stiffness: 200, damping: 20 });
  const sizes = p.options.find((g) => g.name === "Size")?.options ?? [];
  return (
    <motion.div
      className="group relative flex flex-col overflow-hidden rounded-[28px] border border-[#d9d5c7] p-6"
      initial={{ opacity: 0, y: 50 }}
      onMouseLeave={() => {
        rx.set(0);
        ry.set(0);
      }}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        ry.set(((e.clientX - r.left) / r.width - 0.5) * 12);
        rx.set(-((e.clientY - r.top) / r.height - 0.5) * 12);
      }}
      ref={ref}
      style={{ rotateX: srx, rotateY: sry, transformPerspective: 900, background: C.card }}
      transition={{ duration: 0.7, delay: (i % 4) * 0.08, ease: [0.22, 1, 0.36, 1] }}
      viewport={{ once: true, margin: "-60px" }}
      whileInView={{ opacity: 1, y: 0 }}
    >
      <div className="absolute inset-x-0 top-0 h-40 opacity-40 blur-2xl transition-opacity group-hover:opacity-70" style={{ background: `radial-gradient(circle at 50% 0%, ${col.liquid}, transparent 70%)` }} />
      <div className="relative mx-auto h-44 w-28">
        <svg className="size-full" viewBox="0 0 100 160">
          <defs>
            <clipPath id={`g-${p.id}`}>
              <path d="M12 8 L88 8 L80 150 Q79 156 73 156 L27 156 Q21 156 20 150 Z" />
            </clipPath>
          </defs>
          <g clipPath={`url(#g-${p.id})`}>
            <rect fill="#ffffff80" height="160" width="100" />
            <motion.rect animate={{ y: seen ? 34 : 160 }} fill={col.liquid} height="160" initial={{ y: 160 }} transition={{ duration: 1.6, ease: [0.65, 0, 0.35, 1], delay: 0.2 }} width="100" />
            {col.haze ? <motion.rect animate={{ y: seen ? 34 : 160 }} fill="#fff" height="160" initial={{ y: 160 }} opacity="0.12" transition={{ duration: 1.6, ease: [0.65, 0, 0.35, 1], delay: 0.2 }} width="100" /> : null}
            <motion.rect animate={{ y: seen ? 18 : 150 }} fill={col.head} height="18" initial={{ y: 150 }} rx="6" transition={{ duration: 1.6, ease: [0.65, 0, 0.35, 1], delay: 0.2 }} width="100" />
            {seen && showing
              ? Array.from({ length: 6 }, (_, k) => (
                  <motion.circle animate={{ cy: [150, 40], opacity: [0, 0.8, 0] }} cx={25 + ((k * 13) % 50)} fill="#fff" key={k} r="1.4" transition={{ duration: 2 + k * 0.3, delay: 1.6 + k * 0.25, repeat: Number.POSITIVE_INFINITY }} />
                ))
              : null}
          </g>
          <path d="M12 8 L88 8 L80 150 Q79 156 73 156 L27 156 Q21 156 20 150 Z" fill="none" stroke="#6b4a3570" strokeWidth="2" />
        </svg>
      </div>
      <div className="relative mt-5 flex items-end justify-between gap-3">
        <h3 className={`${DISPLAY} text-3xl`} style={{ color: C.ink }}>
          {p.name}
        </h3>
        {f.abv ? (
          <span className="shrink-0 rounded-full px-2.5 py-1 font-semibold text-xs" style={{ background: col.liquid, color: col.liquid === "#2a160b" || col.liquid === "#5a2a10" ? C.foam : C.ink }}>
            {f.abv}%
          </span>
        ) : null}
      </div>
      {f.note ? (
        <p className="relative mt-2 text-sm" style={{ color: C.muted }}>
          {f.note}
        </p>
      ) : null}
      {f.ibu !== null ? (
        <div className="relative mt-4">
          <div className="flex justify-between text-[11px] uppercase tracking-widest" style={{ color: C.muted }}>
            <span>Bitterness</span>
            <span>{f.ibu} IBU</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#d9d5c7]">
            <motion.div animate={{ width: seen ? `${Math.min(100, (f.ibu / 60) * 100)}%` : 0 }} className="h-full rounded-full" style={{ background: `linear-gradient(90deg, ${C.sand}, ${C.brand})` }} transition={{ duration: 1.2, delay: 0.8 }} />
          </div>
        </div>
      ) : null}
      <div className="relative mt-auto flex gap-2 pt-5">
        {(sizes.length ? sizes : [{ name: "", price: 0 }]).map((s) => (
          <div className="flex-1 rounded-2xl border border-[#d9d5c7] px-2 py-2 text-center" key={s.name}>
            <div className="text-[10px] uppercase tracking-widest" style={{ color: C.muted }}>
              {s.name || "Glass"}
            </div>
            <div className="font-bold" style={{ color: C.brand }}>
              {eur(p.price + s.price)}
            </div>
          </div>
        ))}
      </div>
    </motion.div>
  );
}

export function Marquee({ items }: { items: string[] }) {
  const row = [...items, ...items];
  return (
    <div className="relative overflow-hidden border-y py-5" style={{ borderColor: C.line, background: C.brand }}>
      <motion.div animate={{ x: ["0%", "-50%"] }} className="flex w-max gap-10 whitespace-nowrap" transition={{ duration: 40, ease: "linear", repeat: Number.POSITIVE_INFINITY }}>
        {row.map((t, i) => (
          <span className={`${DISPLAY} flex items-center gap-10 text-4xl md:text-6xl`} key={`${t}-${i}`} style={{ color: C.bg }}>
            {t}
            <svg className="size-8 md:size-10" viewBox="0 0 24 24">
              <path d="M12 2l2.6 6.9L22 9.3l-5.8 4.6L18 21l-6-4-6 4 1.8-7.1L2 9.3l7.4-.4z" fill={C.sand} />
            </svg>
          </span>
        ))}
      </motion.div>
    </div>
  );
}

export function SectionHead({ kicker, title, accent, note }: { kicker: string; title: string; accent?: string; note?: string }) {
  return (
    <Reveal>
      <p className="text-sm uppercase tracking-[0.3em]" style={{ color: C.brand }}>
        {kicker}
      </p>
      <h2 className={`${DISPLAY} mt-4 text-6xl md:text-8xl`} style={{ color: C.ink }}>
        {title} {accent ? <span style={{ color: C.brand }}>{accent}</span> : null}
      </h2>
      {note ? (
        <p className="mt-6 max-w-xl text-lg" style={{ color: C.muted }}>
          {note}
        </p>
      ) : null}
    </Reveal>
  );
}

/** A menu in tabs: names, what is in them, choices and prices. */
export function MenuTabs({ id, groups }: { id: string; groups: { label: string; items: Product[] }[] }) {
  const [tab, setTab] = useState(groups[0]?.label ?? "");
  const list = groups.find((g) => g.label === tab)?.items ?? [];
  return (
    <>
      <div className="no-scrollbar mt-12 flex gap-2 overflow-x-auto pb-2">
        {groups.map(({ label: c }) => (
          <button
            className="relative shrink-0 rounded-full border px-5 py-2.5 font-semibold text-sm transition-colors"
            key={c}
            onClick={() => setTab(c)}
            style={{ borderColor: tab === c ? C.ink : C.line, color: tab === c ? C.bg : C.ink }}
            type="button"
          >
            {tab === c ? <motion.span className="absolute inset-0 rounded-full" layoutId={`${id}-tab`} style={{ background: C.ink }} transition={{ type: "spring", stiffness: 400, damping: 32 }} /> : null}
            <span className="relative">{c}</span>
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.div animate={{ opacity: 1, y: 0 }} className="mt-10 grid gap-x-12 md:grid-cols-2" exit={{ opacity: 0, y: -10 }} initial={{ opacity: 0, y: 16 }} key={tab} transition={{ duration: 0.35 }}>
          {list.map((p) => (
            <div className="group flex gap-4 border-b py-5" key={p.id} style={{ borderColor: C.line }}>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-3">
                  <h3 className="font-bold text-lg transition-colors group-hover:text-[#9a7a60]" style={{ color: C.ink }}>
                    {p.name}
                  </h3>
                  <span className="h-px flex-1 border-b border-dotted" style={{ borderColor: C.tan }} />
                  <span className="font-bold" style={{ color: C.brand }}>
                    {p.price ? eur(p.price) : ""}
                  </span>
                </div>
                {p.description ? (
                  <p className="mt-1 text-sm" style={{ color: C.muted }}>
                    {p.description}
                  </p>
                ) : null}
                {p.options.length ? (
                  <p className="mt-1 text-xs uppercase tracking-wider" style={{ color: C.brand }}>
                    {p.options.map((g) => `${g.name}: ${g.options.map((o) => o.name + (o.price ? ` +${eur(o.price)}` : "")).join(" · ")}`).join("  —  ")}
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </motion.div>
      </AnimatePresence>
    </>
  );
}

/** Cocktails as cards that scroll sideways. */
export function CardRow({ list }: { list: Product[] }) {
  return (
    <motion.div
      className="mt-14 flex snap-x gap-5 overflow-x-auto px-6 pb-6 md:px-12"
      initial={{ opacity: 0, x: 160 }}
      style={{ scrollbarColor: `${C.tan} transparent`, scrollbarWidth: "thin" }}
      transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
      viewport={{ once: true }}
      whileInView={{ opacity: 1, x: 0 }}
    >
      {list.map((p) => (
        <div className="relative w-72 shrink-0 snap-center overflow-hidden rounded-[28px] border border-[#d9d5c7] p-6" key={p.id} style={{ background: `linear-gradient(170deg, ${C.sand}66, ${C.card} 60%)` }}>
          <div className="absolute -top-10 -right-10 size-40 rounded-full blur-2xl" style={{ background: `${C.sand}80` }} />
          <p className="relative text-[11px] uppercase tracking-[0.25em]" style={{ color: C.muted }}>
            {p.category.replace("Cocktails", "").trim()}
          </p>
          <h3 className={`${DISPLAY} relative mt-3 text-[28px]`} style={{ color: C.ink }}>
            {p.name}
          </h3>
          <p className="relative mt-3 min-h-[60px] text-sm" style={{ color: C.muted }}>
            {p.description}
          </p>
          <p className="relative mt-4 font-bold text-2xl" style={{ color: C.brand }}>
            {eur(p.price)}
          </p>
        </div>
      ))}
    </motion.div>
  );
}

export function Counter({ to }: { to: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 1600);
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seen, to]);
  return <span ref={ref}>{n}</span>;
}

/** The page around a bar's site: loading, missing, or the site itself. */
export function SiteFrame({ menu, loading, children }: { menu: Menu | null | undefined; loading: string; children: (menu: Menu) => ReactNode }) {
  if (menu === undefined) {
    return (
      <div className="grid min-h-dvh place-items-center" style={{ background: C.bg }}>
        <motion.div animate={{ scale: [1, 1.15, 1] }} className={`${DISPLAY} text-4xl`} style={{ color: C.brand }} transition={{ duration: 1.2, repeat: Number.POSITIVE_INFINITY }}>
          {loading}
        </motion.div>
      </div>
    );
  }
  if (menu === null) {
    return (
      <div className="grid min-h-dvh place-items-center text-center" style={{ background: C.bg, color: C.ink }}>
        <p>This site is not available.</p>
      </div>
    );
  }
  return (
    <MotionConfig reducedMotion="user">
      {/* The page scrollbar follows the site, not the visitor's panel theme */}
      <style>{`html:root{color-scheme:light;background:${C.bg};scrollbar-color:${C.tan} ${C.bg}}`}</style>
      <div className="min-h-dvh scroll-smooth antialiased selection:bg-[#d4c0a8] selection:text-black" style={{ background: C.bg }}>
        {children(menu)}
      </div>
    </MotionConfig>
  );
}
