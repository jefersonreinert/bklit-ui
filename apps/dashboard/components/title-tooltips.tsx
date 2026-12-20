"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * App-wide tooltips: every element with a `title` shows a styled tooltip
 * (in the theme's ink, below the element, like TradingView) instead of
 * the browser's plain one. The title moves to `data-tip` on hover so the
 * native tooltip never appears; buttons that had only an icon keep the
 * text as their accessible name.
 *
 * The first tooltip waits a moment; moving to the next button shows it
 * right away (like TradingView's toolbars). Touch screens get none.
 */

const DELAY_MS = 450;
/** Moving to another button within this time shows its tip at once. */
const WARM_MS = 500;
const GAP = 6;
const EDGE = 6;

interface Tip {
  text: string;
  rect: DOMRect;
  id: number;
  /** "right" for vertical toolbars (data-tip-side on an ancestor) */
  side: "bottom" | "right";
}

/** Takes the element's title over; returns the tooltip text. */
function adopt(el: Element): string | null {
  const title = el.getAttribute("title");
  if (title) {
    el.setAttribute("data-tip", title);
    el.removeAttribute("title");
    if (
      !(el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby")) &&
      !el.textContent?.trim()
    ) {
      el.setAttribute("aria-label", title);
    }
  }
  return el.getAttribute("data-tip");
}

export function TitleTooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current: Element | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let shown = false;
    let lastHide = 0;
    let seq = 0;

    const clear = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const hide = () => {
      clear();
      if (shown) {
        lastHide = Date.now();
      }
      shown = false;
      current = null;
      setTip(null);
    };
    const show = (el: Element) => {
      const text = el.getAttribute("data-tip");
      if (!(text && el.isConnected)) {
        return;
      }
      shown = true;
      seq += 1;
      const side =
        el.closest("[data-tip-side]")?.getAttribute("data-tip-side") ===
        "right"
          ? "right"
          : "bottom";
      setTip({ text, rect: el.getBoundingClientRect(), id: seq, side });
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        return;
      }
      const target = e.target as Element | null;
      const el = target?.closest?.("[title],[data-tip]") ?? null;
      if (el === current) {
        // React may have set a new title on the same element
        if (el?.hasAttribute("title")) {
          adopt(el);
        }
        return;
      }
      const warm = shown || Date.now() - lastHide < WARM_MS;
      hide();
      if (!el || el.tagName === "IFRAME" || !adopt(el)) {
        return;
      }
      current = el;
      if (warm) {
        show(el);
      } else {
        timer = setTimeout(() => show(el), DELAY_MS);
      }
    };
    const onOut = (e: PointerEvent) => {
      const to = e.relatedTarget as Node | null;
      if (current && !(to && current.contains(to))) {
        hide();
      }
    };
    const onPress = () => {
      // A click hides it; hovering the same button again shows it again
      clear();
      shown = false;
      lastHide = 0;
      current = null;
      setTip(null);
    };

    // A title set while the pointer is over the element (e.g. "Ocultar" →
    // "Mostrar" after a click) is taken over before the browser shows it
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.target instanceof Element && r.target.hasAttribute("title")) {
          if (r.target === current || r.target.contains(current)) {
            adopt(r.target);
          }
        }
      }
    });
    mo.observe(document.body, {
      attributes: true,
      attributeFilter: ["title"],
      subtree: true,
    });

    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerout", onOut, true);
    document.addEventListener("pointerdown", onPress, true);
    document.addEventListener("keydown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      clear();
      mo.disconnect();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerout", onOut, true);
      document.removeEventListener("pointerdown", onPress, true);
      document.removeEventListener("keydown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // Below the element and centred, flipped above near the bottom edge,
  // always inside the window
  useLayoutEffect(() => {
    const el = box.current;
    if (!(el && tip)) {
      return;
    }
    const { rect } = tip;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (tip.side === "right" && rect.right + GAP + w < vw - EDGE) {
      el.style.left = `${Math.round(rect.right + GAP + 2)}px`;
      el.style.top = `${Math.round(
        Math.min(
          Math.max(EDGE, rect.top + rect.height / 2 - h / 2),
          vh - h - EDGE
        )
      )}px`;
      el.dataset.side = "right";
      el.style.visibility = "visible";
      return;
    }
    const left = Math.min(
      Math.max(EDGE, rect.left + rect.width / 2 - w / 2),
      vw - w - EDGE
    );
    let top = rect.bottom + GAP;
    let side = "bottom";
    if (top + h > vh - EDGE) {
      top = rect.top - h - GAP;
      side = "top";
    }
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(Math.max(EDGE, top))}px`;
    el.dataset.side = side;
    el.style.visibility = "visible";
  }, [tip]);

  if (!tip) {
    return null;
  }
  return (
    <div
      className="title-tip pointer-events-none fixed z-[1000] max-w-72 whitespace-pre-line rounded-md bg-foreground px-2 py-1 font-medium text-[12px] text-background leading-snug shadow-[0_6px_20px_rgba(0,0,0,0.25)]"
      key={tip.id}
      ref={box}
      role="tooltip"
      style={{ left: 0, top: 0, visibility: "hidden" }}
    >
      {tip.text}
    </div>
  );
}
