"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

/**
 * Mounts its children only when they come near the screen, and never
 * before the sheet has finished opening: the gauges and charts below the
 * fold cost nothing until the user scrolls to them.
 */
export function Deferred({
  children,
  minHeight,
}: {
  children: ReactNode;
  minHeight: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || shown) {
      return;
    }
    let io: IntersectionObserver | null = null;
    // Let the sheet slide in first
    const t = setTimeout(() => {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setShown(true);
          }
        },
        { rootMargin: "240px 0px" }
      );
      io.observe(el);
    }, 350);
    return () => {
      clearTimeout(t);
      io?.disconnect();
    };
  }, [shown]);
  return shown ? (
    children
  ) : (
    <div aria-hidden="true" ref={ref} style={{ minHeight }} />
  );
}
