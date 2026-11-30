"use client";

import type { ContractFields } from "@/lib/hr/contract";
import { textBlocks } from "@/lib/hr/contract";
import { letterheadFooter } from "@/lib/hr/contract-pdf";
import { VENUES } from "@/lib/ops/sheet-pdf";
import { cn } from "@/lib/utils";

/**
 * A contract on screen as on paper: the bar's letterhead (logo on top,
 * contacts at the bottom) around the frozen text, the same as the PDF.
 */
export function ContractPaper({
  text,
  company,
  fields,
  className,
}: {
  text: string;
  company?: string | null;
  fields?: ContractFields;
  className?: string;
}) {
  const { title, lines } = textBlocks(text);
  const bar = company ?? fields?.company ?? "";
  const venue = VENUES[bar];
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const footer = venue && fields ? letterheadFooter(bar, fields) : [];
  return (
    <article
      className={cn(
        "overflow-y-auto rounded-xl border bg-white font-serif text-black leading-relaxed",
        className
      )}
    >
      {venue?.logo ? (
        <div className="flex justify-center px-4 pt-5">
          {/* biome-ignore lint/performance/noImgElement: static brand file */}
          <img
            alt={venue.name}
            className="h-16 w-auto max-w-[45%] object-contain"
            height={64}
            src={`${base}${venue.logo}`}
            width={128}
          />
        </div>
      ) : null}
      <div className="p-4">
        <p className="mb-3 text-center font-bold underline underline-offset-2">
          {title}
        </p>
        {lines.map((l, i) => (
          <p
            className={l.heading ? "mt-3 font-bold" : "mb-1.5"}
            // biome-ignore lint/suspicious/noArrayIndexKey: static text, lines may repeat
            key={i}
          >
            {l.text}
          </p>
        ))}
      </div>
      {footer.length ? (
        <div
          className="border-t px-4 py-3 text-center font-sans font-semibold text-[10px] tracking-[0.15em]"
          style={{ color: venue?.accent, borderColor: "#eee" }}
        >
          {footer.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      ) : null}
    </article>
  );
}
