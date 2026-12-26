"use client";

import { motion } from "motion/react";
import { useMemo } from "react";
import { BrewHero } from "./brew-hero";
import { BrewNav } from "./brew-nav";
import { Brewery3D } from "./brewery-3d";
import { BeerCard, C, CardRow, Counter, DISPLAY, eur, Marquee, type Menu, MenuTabs, Reveal, SectionHead, SiteFrame, useMenu } from "./site-kit";

/**
 * The Brew's public website: a craft brewery in Sliema. Built from the
 * bar's POS menu, so beers, dishes, cocktails and prices are always the
 * ones on the till. The app's beige theme, with amber only in the beer; motion on
 * scroll (the pint fills, bubbles rise, the brewing line draws itself).
 */

/* --------------------------------- pieces --------------------------------- */

function Hop({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <svg className={className} style={style} viewBox="0 0 64 80">
      <path d="M32 2 C34 8 34 10 32 14" fill="none" stroke="#7da34a" strokeWidth="3" />
      {[
        [32, 22],
        [22, 32],
        [42, 32],
        [32, 40],
        [20, 48],
        [44, 48],
        [32, 56],
        [26, 66],
        [38, 66],
      ].map(([x = 0, y = 0], i) => (
        <path d={`M${x} ${y - 10} Q${x + 11} ${y} ${x} ${y + 10} Q${x - 11} ${y} ${x} ${y - 10} Z`} fill={i % 2 ? "#8fbf4f" : "#a6d160"} key={i} stroke="#5f8a30" strokeWidth="1" />
      ))}
    </svg>
  );
}

function Kitchen({ menu }: { menu: Menu }) {
  const FOOD = ["Beer Snacks", "Burgers", "Ribs & Flatbread", "The Brew Signature", "Platters", "Tastes of Mexico", "Fish Corner", "Salads", "Desserts"];
  const cats = FOOD.filter((c) => menu.products.some((p) => p.category === c));
  return (
    <section className="px-6 py-28 md:px-12" id="kitchen" style={{ background: C.bg }}>
      <div className="mx-auto max-w-6xl">
        <SectionHead accent="kitchen" kicker="Grill & kitchen" note="Wings, 12-hour ribs, burgers and beer platters — food made to sit next to a cold pint." title="The" />
        <MenuTabs groups={cats.map((c) => ({ label: c, items: menu.products.filter((p) => p.category === c) }))} id="kitchen" />
      </div>
    </section>
  );
}

function Cocktails({ menu }: { menu: Menu }) {
  const SECTIONS = ["Signature Cocktails", "Signature Beer Cocktails", "Premium Classics & Twists", "Classic Cocktails"];
  const list = menu.products.filter((p) => SECTIONS.includes(p.category) && p.price > 1);
  return (
    <section className="overflow-hidden py-28" id="cocktails" style={{ background: `linear-gradient(180deg, ${C.bg}, ${C.alt} 50%, ${C.bg})` }}>
      <div className="mx-auto max-w-6xl px-6 md:px-12">
        <SectionHead accent="bar" kicker={`${list.length} cocktails`} note="Signatures, beer cocktails, premium twists and the classics — 3pm to 7pm, your second classic is €1." title="The cocktail" />
      </div>
      <CardRow list={list} />
    </section>
  );
}

function GinLibrary({ menu }: { menu: Menu }) {
  const gins = menu.products.filter((p) => p.category === "Gin" && !/Bottle/.test(p.name));
  const by = new Map<string, number>();
  for (const g of gins) by.set(g.subcategory ?? "Other", (by.get(g.subcategory ?? "Other") ?? 0) + 1);
  const countries = [...by.entries()].sort((a, b) => b[1] - a[1]);
  const spirits = menu.products.filter((p) => ["Whiskey", "Rum", "Vodka", "Tequila", "Cognac"].includes(p.category)).length;
  return (
    <section className="relative overflow-hidden px-6 py-28 md:px-12" id="gin" style={{ background: C.alt }}>
      <Hop className="absolute top-10 -right-10 w-48 rotate-12 opacity-20" />
      <div className="mx-auto grid max-w-6xl gap-16 md:grid-cols-2 md:items-center">
        <Reveal>
          <p className="text-sm uppercase tracking-[0.3em]" style={{ color: C.brand }}>
            The gin library
          </p>
          <div className={`${DISPLAY} mt-4 text-[34vw] md:text-[220px]`} style={{ color: C.brand }}>
            <Counter to={gins.length} />
          </div>
          <h2 className={`${DISPLAY} text-5xl md:text-6xl`} style={{ color: C.ink }}>
            gins from {countries.length} countries
          </h2>
          <p className="mt-6 max-w-md text-lg" style={{ color: C.muted }}>
            Pick a bottle, pick a premium tonic — Fentimans, Fever-Tree or Thomas Henry. Plus {spirits} whiskies, rums, tequilas and more behind the bar.
          </p>
        </Reveal>
        <div className="flex flex-wrap gap-2.5">
          {countries.map(([c, n], i) => (
            <motion.span
              className="rounded-full border px-4 py-2 text-sm"
              initial={{ opacity: 0, scale: 0.8 }}
              key={c}
              style={{ borderColor: C.line, backgroundColor: C.card, color: C.ink }}
              transition={{ delay: i * 0.04, type: "spring", stiffness: 300, damping: 20 }}
              viewport={{ once: true }}
              whileHover={{ scale: 1.08, backgroundColor: C.sand, color: C.ink }}
              whileInView={{ opacity: 1, scale: 1 }}
            >
              {c} <b style={{ color: C.brand }}>{n}</b>
            </motion.span>
          ))}
        </div>
      </div>
    </section>
  );
}

function Specials({ menu }: { menu: Menu }) {
  const find = (n: string) => menu.products.find((p) => p.name === n);
  const wings = find("Wings Thursday");
  const ribs = find("Ribs Sunday");
  const cards = [
    wings ? { day: "Thursday", t: "Unlimited wings", price: wings.price, c: C.sand } : null,
    ribs ? { day: "Sunday", t: "Unlimited ribs", price: ribs.price, c: C.tan } : null,
    { day: "Daily 3–7pm", t: "Second classic cocktail", price: 1, c: "#e3d6c1" },
  ].filter(Boolean) as { day: string; t: string; price: number; c: string }[];
  return (
    <section className="px-6 py-28 md:px-12" id="specials" style={{ background: C.bg }}>
      <div className="mx-auto max-w-6xl">
        <SectionHead accent="week" kicker="Specials" title="Every" />
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {cards.map((c, i) => (
            <Reveal delay={i * 0.1} key={c.t}>
              <motion.div className="relative h-full overflow-hidden rounded-[28px] p-8" style={{ background: c.c }} transition={{ type: "spring", stiffness: 300 }} whileHover={{ y: -8, rotate: -1 }}>
                <p className="font-semibold text-sm uppercase tracking-[0.25em]" style={{ color: `${C.ink}b3` }}>
                  {c.day}
                </p>
                <h3 className={`${DISPLAY} mt-6 text-5xl`} style={{ color: C.ink }}>
                  {c.t}
                </h3>
                <p className={`${DISPLAY} mt-10 text-7xl`} style={{ color: C.ink }}>
                  {eur(c.price)}
                </p>
              </motion.div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Visit({ menu }: { menu: Menu }) {
  return (
    <section className="relative overflow-hidden px-6 pt-28 pb-12 md:px-12" id="visit" style={{ background: C.sand }}>
      <div className="mx-auto max-w-7xl">
        <Reveal>
          <h2 className={`${DISPLAY} text-[18vw] md:text-[12rem]`} style={{ color: C.ink }}>
            Cheers,
            <br />
            Sliema.
          </h2>
        </Reveal>
        <div className="mt-14 grid gap-10 md:grid-cols-3">
          <div>
            <p className="font-bold text-sm uppercase tracking-[0.25em]" style={{ color: `${C.ink}b3` }}>
              Find us
            </p>
            <p className="mt-3 font-semibold text-xl" style={{ color: C.ink }}>
              {menu.name}
              <br />
              Sliema, Malta
            </p>
            <a className="mt-4 inline-block rounded-full px-5 py-2.5 font-bold text-sm" href="https://www.google.com/maps/search/?api=1&query=The+Brew+Sliema+Malta" rel="noopener" style={{ background: C.ink, color: C.bg }} target="_blank">
              Open in Maps
            </a>
          </div>
          <div>
            <p className="font-bold text-sm uppercase tracking-[0.25em]" style={{ color: `${C.ink}b3` }}>
              Groups & parties
            </p>
            <p className="mt-3 text-lg" style={{ color: C.ink }}>
              Beer open bars, unlimited wings and suckling pig packages for 14 or more guests.
            </p>
          </div>
          <div>
            <p className="font-bold text-sm uppercase tracking-[0.25em]" style={{ color: `${C.ink}b3` }}>
              Take it home
            </p>
            <p className="mt-3 text-lg" style={{ color: C.ink }}>
              Fresh house beer to go in 1 L and 2 L bottles, and our own Pilsner Gin.
            </p>
          </div>
        </div>
        <div className="mt-20 flex flex-wrap items-center justify-between gap-4 border-t pt-6 text-sm" style={{ borderColor: `${C.ink}33`, color: `${C.ink}b3` }}>
          <span>© {new Date().getFullYear()} {menu.name}</span>
          <span>Please drink responsibly · 17+</span>
        </div>
      </div>
    </section>
  );
}

export function BrewSite({ company = "the-brew" }: { company?: string }) {
  const menu = useMenu(company);
  const beers = useMemo(() => (menu?.products ?? []).filter((p) => p.category === "Craft Beer" && p.price > 1 && !/Happy/.test(p.name)), [menu]);
  return (
    <SiteFrame loading="Pouring…" menu={menu}>
      {(live) => (
        <>
          <BrewNav C={C} display={DISPLAY} />
          <BrewHero C={C} beers={beers.length} display={DISPLAY} gins={live.products.filter((p) => p.category === "Gin" && !/Bottle/.test(p.name)).length} />
          <Marquee items={beers.map((b) => b.name)} />
          <section className="px-6 py-28 md:px-12" id="beers" style={{ background: C.bg }}>
            <div className="mx-auto max-w-7xl">
              <SectionHead accent="tap" kicker="Brewed in-house" note="From a lemony shandy to a 7.3% Brut IPA. Not sure? Grab a tasting paddle of four to seven." title="On" />
              <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {beers.map((p, i) => (
                  <BeerCard i={i} key={p.id} p={p} />
                ))}
              </div>
            </div>
          </section>
          <Brewery3D C={C} display={DISPLAY} />
          <Kitchen menu={live} />
          <Cocktails menu={live} />
          <GinLibrary menu={live} />
          <Specials menu={live} />
          <Visit menu={live} />
        </>
      )}
    </SiteFrame>
  );
}
