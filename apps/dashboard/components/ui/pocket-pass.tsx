"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/* ──────────────────────────────────────────────────────────────────────────
   Pocket Pass — a stitched leather sleeve of cards you can actually pull.

   Cards sit in a leather pocket with only their tabs showing. Grab a tab and
   drag it up (or click it) and the card slides out on a spring, tilting with
   the speed of your hand, while the rest sink back into the pocket. The
   pulled card shows what's on it: a segmented meter, stats and a masked key
   you can copy. Flick it down, click the pocket or press Esc to tuck it away.

   The leather has real grain, an inset stitch line and a thumb notch, and
   catches the light from your cursor. Onyx in the dark, saddle tan in the
   light, or pick one. Scales to any width; no dependencies.
   ────────────────────────────────────────────────────────────────────────── */

export type PocketPassStat = { label: string; value: React.ReactNode };

export type PocketPassItem = {
  id: string;
  /** big title on the tab, e.g. "GLM 5.3" */
  name: string;
  /** small caps label on the right of the tab */
  provider?: string;
  /** card colour, any CSS colour (hex lets the text colour auto-pick) */
  color: string;
  /** icon on the tab; defaults to a monogram of the provider */
  icon?: React.ReactNode;
  /** balance meter on the pulled card */
  usage?: { left: number; total: number; unit?: string };
  /** up to three stats on the pulled card */
  stats?: PocketPassStat[];
  /** a key to copy; only the last four characters are shown */
  secret?: string;
};

export type PocketPassProps = {
  items: PocketPassItem[];
  /** stamped on the pocket */
  label?: string;
  /** small mark before the label */
  mark?: React.ReactNode;
  /** "auto" is onyx in dark mode and saddle in light mode */
  leather?: "auto" | "onyx" | "saddle" | "oxblood" | "sage";
  /** controlled: id of the pulled card, or null */
  selected?: string | null;
  defaultSelected?: string | null;
  onSelectedChange?: (id: string | null) => void;
  onCopy?: (item: PocketPassItem) => void;
  watermark?: boolean;
  watermarkHref?: string;
  /** Texts on the pulled card (defaults are English). */
  labels?: { left?: string; of?: string; copy?: string; copied?: string };
  className?: string;
  style?: React.CSSProperties;
};

/* ── geometry, all in cqw (1 = 1% of the component's width) ───────────── */

const CARD_H = 60;
const POCKET_H = 66;
const REVEAL = 47;

const POCKET =
  "M6 0H35.2C39.6 0 41 1.6 42.6 4.2C44.2 6.9 46.6 8.2 50 8.2C53.4 8.2 55.8 6.9 57.4 4.2C59 1.6 60.4 0 64.8 0H94Q100 0 100 6V60Q100 66 94 66H6Q0 66 0 60V6Q0 0 6 0Z";
const STITCH =
  "M6.4 2.7H34.2C38.2 2.7 39.4 4.2 40.8 6.4C42.8 9.6 46 10.9 50 10.9C54 10.9 57.2 9.6 59.2 6.4C60.6 4.2 61.8 2.7 65.8 2.7H93.6Q97.3 2.7 97.3 6.4V59.6Q97.3 63.3 93.6 63.3H6.4Q2.7 63.3 2.7 59.6V6.4Q2.7 2.7 6.4 2.7Z";

function inkFor(c: string) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return "#fff";
  let h = m[1] as string;
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.42 ? "#17171a" : "#fff";
}

const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(n);

function Monogram({ text }: { text: string }) {
  return (
    <span className="pp-mono" aria-hidden>
      {(text.trim()[0] || "•").toUpperCase()}
    </span>
  );
}

function DefaultMark() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className="pp-mark">
      <path d="M3 5.5Q3 3 5.5 3H7.6C8.6 3 8.9 5.6 10 5.6S11.4 3 12.4 3H14.5Q17 3 17 5.5V14.5Q17 17 14.5 17H5.5Q3 17 3 14.5Z" fill="currentColor" />
    </svg>
  );
}

/* ── watermark ─────────────────────────────────────────────────────────── */

const MOUSE_PX = [".2222......2222.", "224422....224422", "244442....244442", "2244223333224422", ".22233333333222.", "..333333333333..", ".33305333305333.", ".33300333300333.", "1133333443333311", ".33333333333333.", "1133331331333311", "..333331133333..", "...3333333333..."];
const MOUSE_COL = ["#141320", "#8e88a8", "#cfcbe3", "#ecebf7", "#ff8cc0", "#ffffff"];
function MouseLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 13) / 16} viewBox="0 0 16 13" shapeRendering="crispEdges" aria-hidden>
      {MOUSE_PX.flatMap((row, y) => row.split("").map((c, x) => (c === "." ? null : <rect key={x + "-" + y} x={x} y={y} width="1.02" height="1.02" fill={MOUSE_COL[+c]} />)))}
    </svg>
  );
}
function Watermark({ href }: { href: string }) {
  return (
    <div className="mt-7 flex justify-center">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Made with MouseUI — open mouseui.21st.dev"
        className="pp-wm group flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 no-underline outline-none backdrop-blur-md transition-[padding,box-shadow] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] hover:pr-2 focus-visible:ring-2"
      >
        <span className="grid h-7 w-7 place-items-center rounded-full transition-transform duration-500 group-hover:rotate-[-8deg]" style={{ background: "linear-gradient(140deg,#3a1f4a,#0d0b16)" }}>
          <MouseLogo />
        </span>
        <span className="text-[13px] font-semibold tracking-[-0.02em]">
          Mouse<span style={{ color: "#c86bff" }}>UI</span>
        </span>
        <span className="grid max-w-0 grid-flow-col items-center gap-1 overflow-hidden whitespace-nowrap font-mono text-[11px] opacity-0 transition-[max-width,opacity] duration-500 ease-[cubic-bezier(.2,.8,.2,1)] group-hover:max-w-[180px] group-hover:opacity-100 group-focus-visible:max-w-[180px] group-focus-visible:opacity-100">
          <span className="mx-1 h-3.5 w-px bg-current opacity-30" />
          mouseui.21st.dev ↗
        </span>
      </a>
    </div>
  );
}

/* ── component ─────────────────────────────────────────────────────────── */

type Spring = { y: number; v: number; t: number; at: number };
type Drag = { i: number; id: number; y0: number; base: number; f: number; last: number; lt: number; vel: number; moved: boolean };

export function PocketPass({
  items,
  label = "Token Pass",
  mark,
  leather = "auto",
  selected,
  defaultSelected = null,
  onSelectedChange,
  onCopy,
  watermark = true,
  watermarkHref = "https://mouseui.21st.dev",
  labels,
  className,
  style,
}: PocketPassProps) {
  const sc = "pp" + React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const n = items.length;
  const step = n <= 5 ? 8 : Math.max(5.6, 40 / n);
  const head = Math.max(0, REVEAL - n * step);
  const pocketTop = head + n * step;
  const H = pocketTop + POCKET_H;

  const [inner, setInner] = React.useState(defaultSelected as string | null);
  const sel = selected !== undefined ? selected : inner;
  const selIdx = sel == null ? -1 : items.findIndex((it) => it.id === sel);
  const [copied, setCopied] = React.useState("");

  const rootRef = React.useRef(null as HTMLDivElement | null);
  const cards = React.useRef([] as (HTMLDivElement | null)[]);
  const heads = React.useRef([] as (HTMLButtonElement | null)[]);
  const pocketRef = React.useRef(null as HTMLDivElement | null);
  const glowRef = React.useRef(null as SVGRadialGradientElement | null);
  const springs = React.useRef([] as Spring[]);
  const pocket = React.useRef({ y: 0, v: 0, t: 0, at: 0 } as Spring);
  const drag = React.useRef(null as Drag | null);
  const hover = React.useRef(-1);
  const peek = React.useRef(0);
  const raf = React.useRef(0);
  const suppress = React.useRef(false);
  const reduced = React.useRef(false);

  const setSel = React.useCallback(
    (id: string | null) => {
      if (selected === undefined) setInner(id);
      onSelectedChange?.(id);
    },
    [selected, onSelectedChange],
  );

  /* targets for every card given the current state */
  const retarget = React.useCallback(
    (stagger: boolean) => {
      const now = performance.now();
      const peeking = now < peek.current;
      for (let i = 0; i < n; i++) {
        const s = springs.current[i] || (springs.current[i] = { y: 0, v: 0, t: 0, at: 0 });
        let t = 0;
        if (selIdx === -1) {
          t = hover.current === i ? -2.8 : 0;
          if (peeking) t = -4.5 - (n - 1 - i) * 0.6;
        } else if (selIdx === i) t = -(head + i * step);
        else t = (n - i) * step + 3;
        const order = selIdx === -1 ? n - 1 - i : Math.abs(i - selIdx);
        s.t = t;
        s.at = stagger && !reduced.current ? now + order * 34 : 0;
      }
    },
    [n, selIdx, head, step],
  );

  const kick = React.useCallback(() => {
    if (raf.current) return;
    let prev = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - prev) / 1000);
      prev = now;
      let busy = false;
      const d = drag.current;
      for (let i = 0; i < n; i++) {
        const s = springs.current[i];
        const el = cards.current[i];
        if (!s || !el) continue;
        if (d && d.i === i) {
          busy = true;
        } else if (reduced.current) {
          s.y = s.t;
          s.v = 0;
        } else {
          const t = now < s.at ? s.y : s.t;
          if (now < s.at) busy = true;
          const a = 250 * (t - s.y) - 25 * s.v;
          s.v += a * dt;
          s.y += s.v * dt;
          if (Math.abs(t - s.y) > 0.01 || Math.abs(s.v) > 0.05) busy = true;
          else {
            s.y = t;
            s.v = 0;
          }
        }
        const rot = (d && d.i === i) || i === selIdx ? Math.max(-2.2, Math.min(2.2, s.v * -0.011)) : 0;
        el.style.transform = `translate3d(0,${s.y.toFixed(3)}cqw,0) rotate(${rot.toFixed(3)}deg)`;
      }
      const p = pocket.current;
      const pa = 320 * -p.y - 16 * p.v;
      p.v += pa * dt;
      p.y += p.v * dt;
      if (Math.abs(p.y) > 0.005 || Math.abs(p.v) > 0.05) busy = true;
      else p.y = p.v = 0;
      if (pocketRef.current) pocketRef.current.style.transform = `translate3d(0,${p.y.toFixed(3)}cqw,0)`;
      if (now < peek.current + 40) busy = true;
      if (busy) raf.current = requestAnimationFrame(tick);
      else raf.current = 0;
    };
    raf.current = requestAnimationFrame(tick);
  }, [n, selIdx]);

  React.useEffect(() => {
    reduced.current = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  }, []);

  const lastSel = React.useRef(null as number | null);
  React.useEffect(() => {
    const changed = lastSel.current !== null && lastSel.current !== selIdx;
    retarget(changed);
    if (lastSel.current === null) {
      for (const s of springs.current) if (s) s.y = s.t;
    } else if (changed && !reduced.current) {
      pocket.current.v += selIdx === -1 ? 16 : -12;
    }
    lastSel.current = selIdx;
    kick();
  }, [retarget, kick, selIdx]);

  React.useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    },
    [],
  );

  /* ── interaction ── */

  const width = () => rootRef.current?.getBoundingClientRect().width || 400;

  const onDown = (i: number) => (e: React.PointerEvent) => {
    if (e.button !== 0 || (selIdx !== -1 && selIdx !== i)) return;
    if ((e.target as HTMLElement).closest("[data-pp-nodrag]")) return;
    const s = springs.current[i] as Spring;
    drag.current = { i, id: e.pointerId, y0: e.clientY, base: s.y, f: 100 / width(), last: s.y, lt: performance.now(), vel: 0, moved: false };
    suppress.current = false;
  };

  const onMove = (i: number) => (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.i !== i || d.id !== e.pointerId) return;
    const dy = (e.clientY - d.y0) * d.f;
    if (!d.moved && Math.abs(e.clientY - d.y0) < 4) return;
    if (!d.moved) {
      d.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    const out = -(head + i * step);
    let y = d.base + dy;
    if (selIdx === -1 && y > 0) y = y * 0.18;
    if (y < out) y = out + (y - out) * 0.25;
    if (selIdx === i && y > out + 30) y = out + 30 + (y - out - 30) * 0.3;
    const now = performance.now();
    const s = springs.current[i] as Spring;
    d.vel = (y - d.last) / Math.max(0.008, (now - d.lt) / 1000);
    d.last = y;
    d.lt = now;
    s.y = y;
    s.v = d.vel;
    kick();
  };

  const onUp = (i: number) => (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.i !== i || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) return;
    suppress.current = true;
    const s = springs.current[i] as Spring;
    const pulled = s.y - d.base;
    s.v = Math.max(-400, Math.min(400, d.vel));
    if (selIdx === -1 && (pulled < -9 || d.vel < -110)) setSel((items[i] as PocketPassItem).id);
    else if (selIdx === i && (pulled > 9 || d.vel > 110)) setSel(null);
    else {
      retarget(false);
      kick();
    }
  };

  const onHead = (i: number) => () => {
    if (suppress.current) {
      suppress.current = false;
      return;
    }
    setSel(selIdx === i ? null : (items[i] as PocketPassItem).id);
  };

  const onHeadKey = (i: number) => (e: React.KeyboardEvent) => {
    if (selIdx !== -1) return;
    const k = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!k) return;
    e.preventDefault();
    heads.current[(i + k + n) % n]?.focus();
  };

  const setHover = (i: number) => {
    if (hover.current === i) return;
    hover.current = i;
    if (selIdx === -1 && !drag.current) {
      retarget(false);
      kick();
    }
  };

  const onPocket = () => {
    if (selIdx !== -1) return setSel(null);
    peek.current = performance.now() + 360;
    retarget(true);
    kick();
    window.setTimeout(() => {
      retarget(true);
      kick();
    }, 380);
  };

  const onRootMove = (e: React.PointerEvent) => {
    const g = glowRef.current;
    const p = pocketRef.current;
    if (!g || !p) return;
    const r = p.getBoundingClientRect();
    g.setAttribute("cx", (((e.clientX - r.left) / r.width) * 100).toFixed(2));
    g.setAttribute("cy", (((e.clientY - r.top) / r.width) * 100).toFixed(2));
    g.setAttribute("r", "42");
  };
  const onRootLeave = () => {
    glowRef.current?.setAttribute("r", "0");
    setHover(-1);
  };

  const copy = (it: PocketPassItem) => {
    if (!it.secret) return;
    navigator.clipboard?.writeText(it.secret).catch(() => {});
    onCopy?.(it);
    setCopied(it.id);
    window.setTimeout(() => setCopied((c) => (c === it.id ? "" : c)), 1400);
  };

  const css = `
@import url('https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500;600&display=swap');
.${sc}{container-type:inline-size;font-family:Geist,ui-sans-serif,system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
.${sc}{--l1:#2c2c2f;--l2:#121213;--edge:rgba(255,255,255,.12);--stitch:rgba(255,255,255,.24);--stitch-s:rgba(0,0,0,.7);--lbl:#ececef;--grain:.5;--shade:rgba(0,0,0,.55)}
.${sc}[data-leather=saddle],.${sc}[data-leather=auto]:not(:is(.dark *)):not(.dark){--l1:#b5773f;--l2:#7b4620;--edge:rgba(255,226,190,.35);--stitch:rgba(255,232,196,.85);--stitch-s:rgba(60,25,5,.55);--lbl:#fff1dc;--grain:.55;--shade:rgba(80,40,10,.38)}
.${sc}[data-leather=oxblood]{--l1:#6a2329;--l2:#330d10;--edge:rgba(255,190,180,.2);--stitch:rgba(240,190,170,.6);--stitch-s:rgba(0,0,0,.6);--lbl:#f6dcd3;--shade:rgba(40,0,0,.5)}
.${sc}[data-leather=sage]{--l1:#5d6b55;--l2:#2f3a2b;--edge:rgba(230,255,220,.22);--stitch:rgba(236,244,222,.62);--stitch-s:rgba(0,0,0,.5);--lbl:#eef4e6;--shade:rgba(20,30,10,.45)}
.${sc} .pp-stage{position:relative;width:100cqw}
.${sc} .pp-card{position:absolute;left:3cqw;width:94cqw;height:${CARD_H}cqw;border-radius:3.6cqw;color:var(--ink);will-change:transform;touch-action:none;user-select:none;-webkit-user-select:none;
background:linear-gradient(112deg,transparent 0 57%,rgba(255,255,255,.11) 57% 63%,rgba(255,255,255,.05) 63% 71%,transparent 71%),linear-gradient(180deg,color-mix(in oklab,var(--c),#fff 16%),var(--c) 30%,color-mix(in oklab,var(--c),#000 22%));
box-shadow:inset 0 .28cqw 0 rgba(255,255,255,.26),inset 0 0 0 .22cqw rgba(0,0,0,.14),0 -.7cqw 2cqw -.7cqw rgba(0,0,0,.55)}
.${sc} .pp-card::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:radial-gradient(60cqw 40cqw at var(--gx,70%) var(--gy,-20%),rgba(255,255,255,.22),transparent 60%);mix-blend-mode:soft-light;opacity:var(--go,0);transition:opacity .4s}
.${sc} .pp-head{all:unset;box-sizing:border-box;position:absolute;inset:0 0 auto 0;display:flex;align-items:center;gap:2cqw;padding:0 3.6cqw 0 4cqw;cursor:grab;border-radius:3.6cqw 3.6cqw 0 0}
.${sc} .pp-head:active{cursor:grabbing}
.${sc} .pp-head:focus-visible{outline:.5cqw solid color-mix(in oklab,var(--ink),transparent 30%);outline-offset:-.9cqw}
.${sc} .pp-name{font-size:4.25cqw;font-weight:500;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;text-shadow:0 .15cqw .3cqw rgba(0,0,0,.18)}
.${sc} .pp-prov{font-family:"Geist Mono",ui-monospace,monospace;font-size:2.35cqw;letter-spacing:.06em;text-transform:uppercase;opacity:.72;white-space:nowrap}
.${sc} .pp-ico{display:grid;place-items:center;width:4.4cqw;height:4.4cqw;flex:none}
.${sc} .pp-ico>*{width:100%;height:100%}
.${sc} .pp-mono{display:grid!important;place-items:center;border-radius:50%;background:color-mix(in oklab,var(--ink),transparent 82%);box-shadow:inset 0 0 0 .2cqw color-mix(in oklab,var(--ink),transparent 55%);font-size:2.5cqw;font-weight:600}
.${sc} .pp-body{position:absolute;left:4cqw;right:4cqw;top:calc(var(--step) + 2.4cqw);display:flex;flex-direction:column;gap:2.6cqw;opacity:0;transform:translateY(1.5cqw);transition:opacity .25s,transform .45s cubic-bezier(.2,.8,.2,1);pointer-events:none}
.${sc} .pp-card[data-open] .pp-body{opacity:1;transform:none;pointer-events:auto;transition-delay:.12s}
.${sc} .pp-big{display:flex;align-items:baseline;gap:1.6cqw}
.${sc} .pp-big b{font-size:8.4cqw;font-weight:600;letter-spacing:-.045em;line-height:1}
.${sc} .pp-big span{font-size:2.9cqw;opacity:.75}
.${sc} .pp-big i{margin-left:auto;font-style:normal;font-family:"Geist Mono",ui-monospace,monospace;font-size:2.3cqw;opacity:.6;letter-spacing:.04em}
.${sc} .pp-meter{display:grid;grid-template-columns:repeat(28,1fr);gap:.55cqw;height:2.1cqw}
.${sc} .pp-meter span{border-radius:.35cqw;background:color-mix(in oklab,var(--ink),transparent 80%)}
.${sc} .pp-meter span[data-on]{background:var(--ink);box-shadow:0 0 1.2cqw color-mix(in oklab,var(--ink),transparent 55%);opacity:.92}
.${sc} .pp-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:2cqw}
.${sc} .pp-stats dt{font-family:"Geist Mono",ui-monospace,monospace;font-size:2cqw;letter-spacing:.08em;text-transform:uppercase;opacity:.6}
.${sc} .pp-stats dd{margin:.6cqw 0 0;font-size:3.3cqw;font-weight:500;letter-spacing:-.01em}
.${sc} .pp-key{display:flex;align-items:center;justify-content:space-between;gap:2cqw;border-radius:2.2cqw;padding:1.3cqw 1.3cqw 1.3cqw 2.6cqw;background:color-mix(in oklab,#000,transparent 80%);box-shadow:inset 0 .2cqw .5cqw rgba(0,0,0,.22),0 .2cqw 0 rgba(255,255,255,.08)}
.${sc} .pp-key code{font-family:"Geist Mono",ui-monospace,monospace;font-size:2.6cqw;letter-spacing:.05em;opacity:.9}
.${sc} .pp-copy{all:unset;box-sizing:border-box;cursor:pointer;font-size:2.4cqw;font-weight:500;padding:1cqw 2.4cqw;border-radius:1.4cqw;background:var(--ink);color:var(--c);transition:transform .2s}
.${sc} .pp-copy:hover{transform:translateY(-.2cqw)}
.${sc} .pp-copy:active{transform:scale(.96)}
.${sc} .pp-copy:focus-visible{outline:.4cqw solid var(--ink);outline-offset:.4cqw}
.${sc} .pp-pocket{position:absolute;left:0;width:100cqw;height:${POCKET_H}cqw;z-index:60;cursor:pointer;will-change:transform}
.${sc} .pp-pocket>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 2.4cqw 3.4cqw var(--shade)) drop-shadow(0 .4cqw .6cqw rgba(0,0,0,.3))}
.${sc} .pp-label{position:absolute;left:7cqw;bottom:8cqw;display:flex;align-items:center;gap:1.8cqw;color:var(--lbl);font-size:4.6cqw;font-weight:500;letter-spacing:-.02em;text-shadow:0 -.15cqw 0 rgba(0,0,0,.55),0 .15cqw 0 rgba(255,255,255,.08);pointer-events:none}
.${sc} .pp-mark{width:4.4cqw;height:4.4cqw;filter:drop-shadow(0 -.15cqw 0 rgba(0,0,0,.5))}
.${sc} .pp-wm{background:rgba(255,253,247,.7);color:#111;border-color:rgba(0,0,0,.08)}
.dark .${sc} .pp-wm,.${sc}.dark .pp-wm{background:rgba(20,20,20,.6);color:#f3f1ea;border-color:rgba(255,255,255,.1)}
@media (prefers-reduced-motion:reduce){.${sc} .pp-body{transition:none}}
`;

  return (
    <div
      ref={rootRef}
      data-leather={leather}
      role="group"
      aria-label={label + " — " + n + " cards"}
      className={cn(sc, "relative mx-auto w-full max-w-[440px]", className)}
      style={style}
      onPointerMove={onRootMove}
      onPointerLeave={onRootLeave}
      onKeyDown={(e) => {
        if (e.key === "Escape" && selIdx !== -1) {
          e.preventDefault();
          const i = selIdx;
          setSel(null);
          window.setTimeout(() => heads.current[i]?.focus(), 0);
        }
      }}
    >
      <style>{css}</style>
      <div className="pp-stage" style={{ height: H + "cqw" }}>
        {items.map((it, i) => {
          const open = selIdx === i;
          const hidden = selIdx !== -1 && !open;
          const u = it.usage;
          const on = u ? Math.round((Math.max(0, Math.min(1, u.left / (u.total || 1)))) * 28) : 0;
          return (
            <div
              key={it.id}
              ref={(el) => {
                cards.current[i] = el;
              }}
              className="pp-card"
              data-open={open ? "" : undefined}
              aria-hidden={hidden || undefined}
              style={
                {
                  top: head + i * step + "cqw",
                  zIndex: open ? 50 : i + 1,
                  "--c": it.color,
                  "--ink": inkFor(it.color),
                  "--step": step + "cqw",
                  "--go": open ? 1 : 0,
                } as React.CSSProperties
              }
              onPointerDown={onDown(i)}
              onPointerMove={(e) => {
                onMove(i)(e);
                if (open) {
                  const r = e.currentTarget.getBoundingClientRect();
                  e.currentTarget.style.setProperty("--gx", ((e.clientX - r.left) / r.width) * 100 + "%");
                  e.currentTarget.style.setProperty("--gy", ((e.clientY - r.top) / r.height) * 100 + "%");
                }
              }}
              onPointerUp={onUp(i)}
              onPointerCancel={onUp(i)}
              onPointerEnter={() => setHover(i)}
            >
              <button
                ref={(el) => {
                  heads.current[i] = el;
                }}
                type="button"
                className="pp-head"
                style={{ height: step + "cqw" }}
                tabIndex={hidden ? -1 : 0}
                aria-expanded={open}
                aria-label={(open ? "Tuck away " : "Pull out ") + it.name + (it.provider ? " by " + it.provider : "")}
                onClick={onHead(i)}
                onKeyDown={onHeadKey(i)}
              >
                <span className="pp-name">{it.name}</span>
                {it.provider && <span className="pp-prov">{it.provider}</span>}
                <span className="pp-ico">{it.icon ?? <Monogram text={it.provider || it.name} />}</span>
              </button>
              <div className="pp-body" aria-hidden={!open}>
                {u && (
                  <>
                    <div className="pp-big">
                      <b>{compact(u.left)}</b>
                      <span>
                        {u.unit || "tokens"} {labels?.left ?? "left"}
                      </span>
                      <i>
                        {labels?.of ?? "of"} {compact(u.total)}
                      </i>
                    </div>
                    <div className="pp-meter" role="meter" aria-valuemin={0} aria-valuemax={u.total} aria-valuenow={u.left} aria-label={it.name + " balance"}>
                      {Array.from({ length: 28 }, (_, k) => (
                        <span key={k} data-on={k < on ? "" : undefined} />
                      ))}
                    </div>
                  </>
                )}
                {it.stats && it.stats.length > 0 && (
                  <dl className="pp-stats">
                    {it.stats.slice(0, 3).map((s) => (
                      <div key={s.label}>
                        <dt>{s.label}</dt>
                        <dd>{s.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {it.secret && (
                  <div className="pp-key" data-pp-nodrag="">
                    <code>{(it.secret.includes("_") ? it.secret.slice(0, it.secret.lastIndexOf("_") + 1) : it.secret.slice(0, 3)) + "•".repeat(8) + it.secret.slice(-4)}</code>
                    <button type="button" className="pp-copy" tabIndex={open ? 0 : -1} onClick={() => copy(it)} aria-label={"Copy " + it.name + " key"}>
                      {copied === it.id ? (labels?.copied ?? "Copied ✓") : (labels?.copy ?? "Copy key")}
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        <div ref={pocketRef} className="pp-pocket" style={{ top: pocketTop + "cqw" }} onPointerUp={(e) => e.button === 0 && onPocket()} onPointerEnter={() => setHover(-1)} aria-hidden>
          <svg viewBox={`0 0 100 ${POCKET_H}`} preserveAspectRatio="none">
            <defs>
              <linearGradient id={sc + "l"} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: "var(--l1)" }} />
                <stop offset="1" style={{ stopColor: "var(--l2)" }} />
              </linearGradient>
              <linearGradient id={sc + "b"} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#fff" stopOpacity=".2" />
                <stop offset=".08" stopColor="#fff" stopOpacity="0" />
                <stop offset=".92" stopColor="#000" stopOpacity="0" />
                <stop offset="1" stopColor="#000" stopOpacity=".35" />
              </linearGradient>
              <radialGradient id={sc + "g"} ref={glowRef} gradientUnits="userSpaceOnUse" cx="70" cy="10" r="0">
                <stop offset="0" stopColor="#fff" stopOpacity=".16" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </radialGradient>
              <filter id={sc + "n"} x="0" y="0" width="100%" height="100%">
                <feTurbulence type="fractalNoise" baseFrequency="2.6" numOctaves="2" seed="7" />
                <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 .9" />
              </filter>
              <filter id={sc + "c"} x="0" y="0" width="100%" height="100%">
                <feTurbulence type="fractalNoise" baseFrequency=".22 .5" numOctaves="3" seed="3" />
                <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -2.4 1.25" />
              </filter>
              <clipPath id={sc + "k"}>
                <path d={POCKET} />
              </clipPath>
            </defs>
            <path d={POCKET} fill={`url(#${sc}l)`} />
            <g clipPath={`url(#${sc}k)`}>
              <rect width="100" height={POCKET_H} filter={`url(#${sc}c)`} opacity=".05" />
              <rect width="100" height={POCKET_H} filter={`url(#${sc}n)`} style={{ opacity: "var(--grain)" }} />
              <rect width="100" height={POCKET_H} fill={`url(#${sc}g)`} style={{ mixBlendMode: "soft-light" }} />
              <path d={POCKET} fill="none" stroke={`url(#${sc}b)`} strokeWidth="2.4" />
              <path d={STITCH} fill="none" stroke="var(--stitch-s)" strokeWidth=".42" strokeDasharray="1.25 .85" strokeLinecap="round" transform="translate(0 .2)" />
              <path d={STITCH} fill="none" stroke="var(--stitch)" strokeWidth=".34" strokeDasharray="1.25 .85" strokeLinecap="round" />
            </g>
            <path d={POCKET} fill="none" stroke="var(--edge)" strokeWidth=".3" />
          </svg>
          <div className="pp-label">
            {mark ?? <DefaultMark />}
            <span>{label}</span>
          </div>
        </div>
      </div>
      {watermark && <Watermark href={watermarkHref} />}
    </div>
  );
}

export default PocketPass;
