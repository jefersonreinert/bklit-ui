"use client";

import { motion, useInView } from "motion/react";
import { useId, useRef, useState } from "react";
import { BASE_PATH } from "@/lib/use-connectors";
import { BrewNav } from "./brew-nav";
import { Process3D } from "./brewery-3d";
import { RIBS } from "./ribs-gl";
import { RibsHero } from "./ribs-hero";
import { BeerCard, C, CardRow, Counter, DISPLAY, eur, Marquee, type Menu, MenuTabs, type Product, Reveal, SectionHead, SiteFrame, useMenu } from "./site-kit";

/**
 * Ribs House's public website: The Brew's site, about ribs. Everything on
 * the menu comes from the bar's POS, so names and prices follow the till.
 */

const LINKS = [
  ["Ribs", "ribs", "Every flavour"],
  ["12 hours", "slow", "From the beer to the plate"],
  ["Trio", "trio", "Three flavours, one board"],
  ["Kitchen", "kitchen", "Steaks, burgers and more"],
  ["Drinks", "beers", "House beer, cocktails and wine"],
  ["Visit", "visit", "Find us in Naxxar"],
] as const;

const STEPS = [
  { t: "The rack", tag: "Pork ribs", d: "It starts with pork ribs on the bone: 500 g a portion, or 650 g if you go XL." },
  { t: "The beer", tag: "Marinate", d: "Our 12-hour ribs are marinated in our own beer, made in-house." },
  { t: "12 hours", tag: "Slow-cook", d: "Then they cook slowly for twelve hours, until the meat is as tender as it gets." },
  { t: "The sauce", tag: "Choose", d: "BBQ, Honey Mustard, Buffalo, Bell Pepper or Inferno. Pick the one you want on your ribs." },
  { t: "The plate", tag: "Eat", d: "Served with fries. A cold house beer on the side is up to you." },
];

/* --------------------------------- the ribs -------------------------------- */

/** Colours of each flavour: its sauce, then what goes on top. */
const LOOKS: [match: RegExp, sauce: string, ...top: string[]][] = [
  [/garlic and parmesan/i, "#c98f4a", "#fff3cf", "#f3dfa6"],
  [/apple/i, "#c4702a", "#e4e3a0", "#c4483a"],
  [/blue cheese/i, "#e3dac4", "#b23a24", "#8fa3b0"],
  [/chimichurri/i, "#7c3a1c", "#6d9436", "#9dbb52"],
  [/popcorn/i, "#e2cd9f", "#fffaf0", "#f3d98c"],
  [/nacho/i, "#b83c1c", "#f0b63c", "#6d9436"],
  [/hot dog/i, "#a8481f", "#e8b24a", "#d98c7a"],
  [/mushroom/i, "#c2a57e", "#7a5a45", "#efe2c8"],
  [/american/i, "#4a1c10"],
  [/jamaican|jerk/i, "#9c3f1a", "#f3c63f", "#f7dd7d"],
  [/tikka/i, "#cc6428", "#f4b0a0", "#ee8f7c"],
];
function look(name: string) {
  const found = LOOKS.find(([m]) => m.test(name));
  return found ? { sauce: found[1], top: found.slice(2) as string[] } : { sauce: "#6b2a14", top: [] };
}

/** The top or bottom edge of the rack, swelling over nine bones. */
const edge = (y: number, dir: 1 | -1, lift: number) =>
  Array.from({ length: 9 }, (_, k) => {
    const i = dir === 1 ? k : 8 - k;
    const to = dir === 1 ? i + 1 : i;
    const at = (n: number) => y - lift * Math.sin((n / 9) * Math.PI);
    return `Q${(20 + (i + 0.5) * 25).toFixed(1)} ${(at(i + 0.5) - dir * 9).toFixed(1)} ${20 + to * 25} ${at(to).toFixed(1)}`;
  }).join("");
const RACK = `M20 44${edge(44, 1, 16)}Q258 70 245 98${edge(98, -1, 10)}Q8 74 20 44Z`;

/** A drawn rack of ribs; the sauce is brushed on when it comes into view. */
function Rack({ name, on = true, className }: { name: string; on?: boolean; className?: string }) {
  const id = useId();
  const { sauce, top } = look(name);
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 265 130">
      <defs>
        <clipPath id={`${id}b`}>
          <motion.rect animate={{ width: on ? 265 : 0 }} height="130" initial={{ width: 0 }} transition={{ duration: 1.3, delay: 0.25, ease: [0.65, 0, 0.35, 1] }} x="0" y="0" />
        </clipPath>
        <clipPath id={`${id}r`}>
          <path d={RACK} />
        </clipPath>
      </defs>
      {Array.from({ length: 8 }, (_, k) => {
        const x = 45 + k * 25;
        const y = 98 - 10 * Math.sin(((k + 1) / 9) * Math.PI);
        return <path d={`M${x - 5} ${y - 14}V${y + 4}q5 5 10 0V${y - 14}Z`} fill="#f6ecd6" key={x} stroke={C.brand} strokeWidth="1.5" />;
      })}
      <path d={RACK} fill="#b56a4c" />
      <g clipPath={`url(#${id}b)`}>
        <path d={RACK} fill={sauce} />
        <g clipPath={`url(#${id}r)`}>
          {Array.from({ length: 9 }, (_, k) => (
            <path d={`M${36 + k * 25} 34Q${29 + k * 25} 66 ${35 + k * 25} 92`} fill="none" key={k} stroke="#fff" strokeLinecap="round" strokeOpacity="0.28" strokeWidth="5" />
          ))}
          {Array.from({ length: 8 }, (_, k) => (
            <path d={`M${45 + k * 25} 26V104`} key={k} stroke="#000" strokeOpacity="0.16" strokeWidth="3" />
          ))}
        </g>
        {top.length
          ? Array.from({ length: 26 }, (_, k) => {
              const x = 34 + ((k * 73) % 200);
              const y = 40 + ((k * 31) % 46) - 10 * Math.sin((x / 265) * Math.PI);
              return <ellipse cx={x} cy={y} fill={top[k % top.length]} key={k} rx={3 + (k % 3)} ry={2.4 + (k % 2)} stroke="#00000030" strokeWidth="0.7" transform={`rotate(${(k * 47) % 180} ${x} ${y})`} />;
            })
          : null}
      </g>
      <path d={RACK} fill="none" stroke={C.brand} strokeOpacity="0.7" strokeWidth="2" />
    </svg>
  );
}

const sizesOf = (p: Product) => p.options.find((g) => g.name === "Size")?.options ?? [];

function RibCard({ p, i }: { p: Product; i: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-80px" });
  const sauces = p.options.find((g) => g.name === "Sauce")?.options ?? [];
  const { sauce } = look(p.name);
  return (
    <motion.div
      className="group relative flex flex-col overflow-hidden rounded-[28px] border p-6"
      initial={{ opacity: 0, y: 50 }}
      ref={ref}
      style={{ background: C.card, borderColor: C.line }}
      transition={{ duration: 0.7, delay: (i % 3) * 0.08, ease: [0.22, 1, 0.36, 1] }}
      viewport={{ once: true, margin: "-60px" }}
      whileInView={{ opacity: 1, y: 0 }}
    >
      <div className="absolute inset-x-0 top-0 h-44 opacity-25 blur-2xl transition-opacity group-hover:opacity-50" style={{ background: `radial-gradient(circle at 50% 0%, ${sauce}, transparent 70%)` }} />
      <Rack className="relative mx-auto w-full max-w-[290px] transition-transform duration-500 group-hover:-rotate-2 group-hover:scale-105" name={p.name} on={seen} />
      <h3 className={`${DISPLAY} relative mt-5 text-[26px] leading-[0.95]`} style={{ color: C.ink }}>
        {p.name}
      </h3>
      <p className="relative mt-3 text-sm" style={{ color: C.muted }}>
        {p.description.replace(/^Sauces:[^.]*\.\s*/, "")}
      </p>
      {sauces.length ? (
        <p className="relative mt-3 flex flex-wrap gap-1.5">
          {sauces.map((s) => (
            <span className="rounded-full border px-2.5 py-1 text-xs" key={s.name} style={{ borderColor: C.tan, color: C.brand }}>
              {s.name}
            </span>
          ))}
        </p>
      ) : null}
      <div className="relative mt-auto flex gap-2 pt-5">
        {sizesOf(p).map((s) => (
          <div className="flex-1 rounded-2xl border px-2 py-2 text-center" key={s.name} style={{ borderColor: C.line }}>
            <div className="text-[10px] uppercase tracking-widest" style={{ color: C.muted }}>
              {s.name}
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

/** "Garlic and Parmesan Slow Cooked Ribs" → "Garlic and Parmesan". */
function shortName(name: string) {
  const s = name
    .replace(/\b(12-Hour )?Slow Cooked (Pork )?Ribs\b( with)?/i, (m) => (/^12/.test(m) ? "12-Hour Classic" : ""))
    .replace(/Slow Cooked|Smoked BBQ Pork Ribs|Pork Ribs|\bRibs\b/gi, (m) => (/BBQ/.test(m) ? "BBQ" : ""))
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^with /i, "");
  return s || name;
}

/** Pick three flavours and see the board. Only a preview: nothing is ordered. */
function Trio({ p }: { p: Product }) {
  const flavours = p.options[0]?.options ?? [];
  const [picked, setPicked] = useState(() => flavours.slice(0, 3).map((f) => f.name));
  const toggle = (name: string) => setPicked((was) => (was.includes(name) ? was.filter((n) => n !== name) : [...was, name].slice(-3)));
  return (
    <section className="px-6 py-28 md:px-12" id="trio" style={{ background: C.sand }}>
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-14 lg:grid-cols-2 lg:items-center">
        <div>
          <SectionHead accent="any three" kicker={p.name} note="Can't decide? Pick three of our slow-cooked flavours and get them on one board." title="Choose" />
          <div className="mt-8 flex flex-wrap gap-2">
            {flavours.map((f) => {
              const on = picked.includes(f.name);
              return (
                <button
                  aria-pressed={on}
                  className="cursor-pointer rounded-full border px-4 py-2 font-semibold text-sm transition-colors"
                  key={f.name}
                  onClick={() => toggle(f.name)}
                  style={{ borderColor: on ? C.ink : `${C.brand}66`, background: on ? C.ink : "transparent", color: on ? C.bg : C.ink }}
                  type="button"
                >
                  {shortName(f.name)}
                </button>
              );
            })}
          </div>
        </div>
        <Reveal>
          <div className="rounded-[36px] p-6 md:p-10" style={{ background: C.brand }}>
            <ul className="grid gap-3">
              {[0, 1, 2].map((n) => {
                const name = picked[n];
                return (
                  <li className="flex min-h-28 items-center gap-4 rounded-3xl px-5 py-3" key={n} style={{ background: name ? C.card : `${C.bg}1f` }}>
                    {name ? (
                      <>
                        <Rack className="w-36 shrink-0 md:w-44" key={name} name={name} />
                        <span className={`${DISPLAY} text-lg leading-none md:text-2xl`} style={{ color: C.ink }}>
                          {shortName(name)}
                        </span>
                      </>
                    ) : (
                      <span className="mx-auto text-sm" style={{ color: C.bg }}>
                        Pick another flavour
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-6 flex items-end justify-between gap-4" style={{ color: C.bg }}>
              <span className="text-sm">Three flavours, served with fries</span>
              <span className={`${DISPLAY} text-6xl`}>{eur(p.price)}</span>
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------------------------------- drinks --------------------------------- */

/** The till keeps the brewer's long note: keep its facts and first sentence. */
function shortBeer(p: Product): Product {
  const [facts = "", note] = p.description.split(" — ");
  const first = note?.match(/^.*?[.!](?=\s|$)/)?.[0] ?? note;
  return { ...p, description: first ? `${facts} · ${first}` : facts };
}

function Drinks({ menu, beers }: { menu: Menu; beers: Product[] }) {
  const of = (c: string) => menu.products.filter((p) => p.category === c && p.price > 0);
  const cocktails = ["Signature Cocktails", "Classic Cocktails", "Alcohol-Free Cocktails"].flatMap(of);
  const wines = of("Wine");
  const colours = [...new Set(wines.map((w) => w.subcategory ?? "Wine"))];
  const bottles = wines.filter((w) => w.subcategory !== "By the Glass").length;
  return (
    <>
      <section className="px-6 py-28 md:px-12" id="beers" style={{ background: C.bg }}>
        <div className="mx-auto max-w-7xl">
          <SectionHead accent="beer" kicker="On draught" note="Brewed by The Brew. It goes into the marinade, and it goes very well with the ribs." title="House" />
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {beers.map((p, i) => (
              <BeerCard i={i} key={p.id} p={shortBeer(p)} />
            ))}
          </div>
        </div>
      </section>
      <section className="overflow-hidden py-28" id="cocktails" style={{ background: `linear-gradient(180deg, ${C.bg}, ${C.alt} 50%, ${C.bg})` }}>
        <div className="mx-auto max-w-6xl px-6 md:px-12">
          <SectionHead accent="bar" kicker={`${cocktails.length} cocktails`} note="Our signatures, the classics, and a couple without alcohol." title="The cocktail" />
        </div>
        <CardRow list={cocktails} />
      </section>
      <section className="px-6 py-28 md:px-12" id="wine" style={{ background: C.alt }}>
        <div className="mx-auto max-w-6xl">
          <Reveal className="flex flex-wrap items-end gap-x-8">
            <div className={`${DISPLAY} text-[34vw] md:text-[220px]`} style={{ color: C.brand }}>
              <Counter to={bottles} />
            </div>
            <h2 className={`${DISPLAY} pb-4 text-5xl md:text-6xl`} style={{ color: C.ink }}>
              wines by
              <br />
              the bottle
            </h2>
          </Reveal>
          <MenuTabs groups={[...colours.map((c) => ({ label: c, items: wines.filter((w) => (w.subcategory ?? "Wine") === c) })), { label: "Gin", items: of("Gin") }]} id="wine" />
        </div>
      </section>
    </>
  );
}

/* ---------------------------------- visit ---------------------------------- */

function Visit({ menu }: { menu: Menu }) {
  const kids = menu.products.filter((p) => p.category === "Kids Menu" && p.price > 0).map((p) => p.price);
  const label = "font-bold text-sm uppercase tracking-[0.25em]";
  const soft = { color: `${C.ink}b3` };
  const pill = "mt-4 inline-block rounded-full px-5 py-2.5 font-bold text-sm";
  return (
    <section className="relative overflow-hidden px-6 pt-28 pb-12 md:px-12" id="visit" style={{ background: C.sand }}>
      <div className="mx-auto max-w-7xl">
        <Reveal>
          <h2 className={`${DISPLAY} text-[17vw] md:text-[12rem]`} style={{ color: C.ink }}>
            Dig in,
            <br />
            Naxxar.
          </h2>
        </Reveal>
        <div className="mt-14 grid gap-10 md:grid-cols-3">
          <div>
            <p className={label} style={soft}>
              Find us
            </p>
            <p className="mt-3 font-semibold text-xl" style={{ color: C.ink }}>
              Ribs House by The Brew
              <br />
              Naxxar, Malta
            </p>
            <a className={pill} href="https://www.google.com/maps/search/?api=1&query=Ribs+House+by+The+Brew+Naxxar+Malta" rel="noopener" style={{ background: C.ink, color: C.bg }} target="_blank">
              Open in Maps
            </a>
          </div>
          {kids.length ? (
            <div>
              <p className={label} style={soft}>
                Kids
              </p>
              <p className="mt-3 text-lg" style={{ color: C.ink }}>
                Little ones have their own menu, from {eur(Math.min(...kids))} to {eur(Math.max(...kids))}.
              </p>
            </div>
          ) : null}
          <div>
            <p className={label} style={soft}>
              Our brewery
            </p>
            <p className="mt-3 text-lg" style={{ color: C.ink }}>
              The beer comes from The Brew, our brewery and grill in Sliema.
            </p>
            <a className={`${pill} border`} href={`${BASE_PATH}/site/`} style={{ borderColor: C.ink, color: C.ink }}>
              Visit The Brew
            </a>
          </div>
        </div>
        <div className="mt-20 flex flex-wrap items-center justify-between gap-4 border-t pt-6 text-sm" style={{ borderColor: `${C.ink}33`, ...soft }}>
          <span>© {new Date().getFullYear()} Ribs House by The Brew</span>
          <span>Please drink responsibly · 17+</span>
        </div>
      </div>
    </section>
  );
}

const FOOD = ["Tagliata Steaks", "The House Legend", "From Mangal", "Street Food", "Kids Menu", "Sides", "Sauces", "Desserts"];

export function RibsSite() {
  const menu = useMenu("ribs-house");
  return (
    <SiteFrame loading="Slow cooking…" menu={menu}>
      {(live) => {
        const pork = live.products.filter((p) => p.category === "Pork Ribs");
        const trio = pork.find((p) => /trio/i.test(p.name));
        const ribs = pork.filter((p) => sizesOf(p).length && p !== trio);
        const others = pork.filter((p) => !sizesOf(p).length && p !== trio);
        const beers = live.products.filter((p) => p.category === "Draught Beer" && p.price > 0);
        const groups = [
          ...(others.length ? [{ label: "Pulled Pork", items: others }] : []),
          ...FOOD.map((c) => ({ label: c, items: live.products.filter((p) => p.category === c) })).filter((g) => g.items.length),
        ];
        return (
          <>
            <BrewNav C={C} display={DISPLAY} links={LINKS} name={["Ribs", "House"]} />
            <RibsHero beers={beers.length} ribs={ribs.length} />
            <Marquee items={ribs.map((p) => shortName(p.name))} />
            <section className="px-6 py-28 md:px-12" id="ribs" style={{ background: C.bg }}>
              <div className="mx-auto max-w-7xl">
                <SectionHead accent="ribs" kicker={`${ribs.length} flavours`} note="All our ribs come with fries. Regular is 500 g; go XL for 650 g." title="The" />
                <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {ribs.map((p, i) => (
                    <RibCard i={i} key={p.id} p={p} />
                  ))}
                </div>
              </div>
            </section>
            <Process3D
              C={C}
              display={DISPLAY}
              id="slow"
              intro="Scroll to follow a rack from the board to your plate."
              kicker="Our 12-hour ribs"
              steps={STEPS}
              story={RIBS}
              title={
                <>
                  Beer <span style={{ color: C.brand }}>to</span> bone
                </>
              }
            />
            {trio ? <Trio p={trio} /> : null}
            <section className="px-6 py-28 md:px-12" id="kitchen" style={{ background: C.bg }}>
              <div className="mx-auto max-w-6xl">
                <SectionHead accent="ribs" kicker="The rest of the menu" note="Tagliata steaks, burgers, fish and more, for everyone else at the table." title="Not only" />
                <MenuTabs groups={groups} id="kitchen" />
              </div>
            </section>
            <Drinks beers={beers} menu={live} />
            <Visit menu={live} />
          </>
        );
      }}
    </SiteFrame>
  );
}
