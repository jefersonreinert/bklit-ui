"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Icon } from "@/lib/icons";
import { sharePdf } from "@/lib/pos/print";
import {
  type CardInk,
  type CardOptions,
  cardSize,
  cardSvg,
  clampMm,
  edgeOf,
  logoBox,
  MAX_MM,
  MIN_MM,
  PAPER_SIZES,
  type Paper,
  pagesOf,
  perPage,
  printHtml,
  svgUrl,
} from "@/lib/reservations/print-card";
import { isActive, type MirrorBooking } from "@/lib/reservations/tableo-mirror";
import { cn } from "@/lib/utils";
import { useVenueMap, venueLogo } from "@/lib/venues";

/**
 * Prints every reservation of a day at once, on the paper chosen: any printer
 * installed on this device (Bluetooth, USB, Wi-Fi) through the system print
 * window, or a PDF for printers that only work with their own phone app.
 */

const STORE = "reservations-print";

interface Prefs {
  /** Id of PAPER_SIZES or "custom". */
  paper: string;
  w: number;
  h: number;
  ink: CardInk;
  showGuests: boolean;
  showTable: boolean;
  showDate: boolean;
  showNote: boolean;
}

const DEFAULTS: Prefs = {
  paper: "a4x2",
  w: 100,
  h: 100,
  ink: "gold",
  showGuests: false,
  showTable: false,
  showDate: false,
  showNote: false,
};

function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    return { ...DEFAULTS, ...saved };
  } catch {
    return DEFAULTS;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = src;
  });
}

/** Logo as a small data URL; all black for thermal printers. */
async function readLogo(src: string, ink: CardInk) {
  const img = await loadImage(src);
  const k = Math.min(1, 700 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("canvas");
  }
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (ink === "black") {
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, c.width, c.height);
  }
  return c.toDataURL("image/png");
}

/** Opens the system print window (the desktop app allows no pop-ups). */
function printDocument(html: string) {
  document.getElementById(STORE)?.remove();
  const frame = document.createElement("iframe");
  frame.id = STORE;
  frame.title = "print";
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  frame.onload = async () => {
    const w = frame.contentWindow;
    if (!w) {
      return;
    }
    await Promise.all(
      [...w.document.querySelectorAll("image")].map((i) =>
        loadImage(i.getAttribute("href") ?? "").catch(() => null)
      )
    );
    w.focus();
    w.print();
  };
  frame.srcdoc = html;
  document.body.append(frame);
}

type Page = Pick<Paper, "w" | "h" | "cols" | "rows">;

/** The same pages as a PDF, up to 300 dpi, exactly the paper's size. */
async function cardsPdf(list: MirrorBooking[], o: CardOptions, paper: Page) {
  const { jsPDF } = await import("jspdf");
  const { w, h } = paper;
  const orientation = h >= w ? "portrait" : "landscape";
  const pdf = new jsPDF({
    unit: "mm",
    format: [w, h],
    orientation,
    compress: true,
  });
  const logo = o.logo ? await loadImage(o.logo) : null;
  const box = logoBox(o);
  // 300 dpi, less on big paper so phones do not run out of memory
  const px = Math.min(300 / 25.4, 2970 / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * px);
  c.height = Math.round(h * px);
  const ctx = c.getContext("2d");
  if (!ctx) {
    throw new Error("canvas");
  }
  const cw = o.size.w * px;
  const ch = o.size.h * px;
  const drawCard = async (b: MirrorBooking, x: number, y: number) => {
    const img = await loadImage(svgUrl(cardSvg(b, { ...o, noLogo: true })));
    ctx.drawImage(img, x, y, cw, ch);
    if (logo) {
      // Drawn apart: Safari may skip images nested in an SVG
      const u = px / 10;
      const k = Math.min(box.w / logo.width, box.h / logo.height);
      const lw = logo.width * k;
      const lh = logo.height * k;
      ctx.drawImage(
        logo,
        x + (box.x + (box.w - lw) / 2) * u,
        y + (box.y + (box.h - lh) / 2) * u,
        lw * u,
        lh * u
      );
    }
  };
  const cols = paper.cols ?? 1;
  for (const [i, page] of pagesOf(list, perPage(paper)).entries()) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    for (const [n, b] of page.entries()) {
      await drawCard(b, (n % cols) * cw, Math.floor(n / cols) * ch);
    }
    if (i) {
      pdf.addPage([w, h], orientation);
    }
    pdf.addImage(c.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, w, h);
  }
  return pdf.output("blob");
}

function Choice({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-pressed={on}
      className={cn(
        "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
        on ? "border-foreground bg-muted font-medium" : "hover:bg-muted/60"
      )}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function Toggle({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <Switch aria-label={label} checked={on} onCheckedChange={onChange} />
    </div>
  );
}

function MmInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  const [text, setText] = useState(String(value));
  return (
    <label className="flex flex-1 flex-col gap-1 text-sm">
      <span className="text-muted-foreground text-xs">{label}</span>
      <Input
        inputMode="numeric"
        max={MAX_MM}
        min={MIN_MM}
        onBlur={() => {
          const n = clampMm(Number.parseFloat(text));
          setText(String(n));
          onChange(n);
        }}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number.parseFloat(e.target.value);
          if (n >= MIN_MM && n <= MAX_MM) {
            onChange(clampMm(n));
          }
        }}
        type="number"
        value={text}
      />
    </label>
  );
}

function PrintPanel({
  company,
  day,
  list,
}: {
  company: string;
  day: string;
  list: MirrorBooking[];
}) {
  const venue = useVenueMap()[company];
  const [p, setP] = useState<Prefs>(loadPrefs);
  const [skip, setSkip] = useState<ReadonlySet<number>>(new Set());
  const [logo, setLogo] = useState<string | null>(null);
  const [logoReady, setLogoReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const src = venueLogo(venue);

  useEffect(() => {
    localStorage.setItem(STORE, JSON.stringify(p));
  }, [p]);

  useEffect(() => {
    if (!venue) {
      return;
    }
    let alive = true;
    setLogoReady(false);
    (src ? readLogo(src, p.ink) : Promise.resolve(null))
      .catch(() => null)
      .then((d) => {
        if (alive) {
          setLogo(d);
          setLogoReady(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [src, p.ink, venue]);

  const preset = PAPER_SIZES.find((s) => s.id === p.paper);
  const w = preset?.w ?? clampMm(p.w);
  const h = preset?.h ?? clampMm(p.h);
  const cols = preset?.cols ?? 1;
  const rows = preset?.rows ?? 1;
  const paper = useMemo<Page>(
    () => ({ w, h, cols, rows }),
    [w, h, cols, rows]
  );
  const opts = useMemo<CardOptions>(
    () => ({
      size: cardSize(paper),
      edge: edgeOf(paper),
      ink: p.ink,
      showGuests: p.showGuests,
      showTable: p.showTable,
      showDate: p.showDate,
      showNote: p.showNote,
      venue: venue?.name ?? "",
      logo,
    }),
    [
      paper,
      p.ink,
      p.showGuests,
      p.showTable,
      p.showDate,
      p.showNote,
      venue?.name,
      logo,
    ]
  );
  const chosen = list.filter((b) => !skip.has(b.tid));
  const first = (chosen.length ? chosen : list).slice(0, cols * rows);
  const sheets = Math.ceil(chosen.length / (cols * rows));
  const ready = logoReady && chosen.length > 0 && !busy;
  const set = (patch: Partial<Prefs>) => setP((x) => ({ ...x, ...patch }));

  const savePdf = async () => {
    setBusy(true);
    setNote("");
    try {
      const blob = await cardsPdf(chosen, opts, paper);
      await sharePdf(blob, `reservas-${company}-${day}.pdf`);
    } catch {
      setNote("Não deu para gerar o PDF. Tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-4 pb-4">
        <div className="flex items-center justify-center rounded-xl bg-muted/60 p-5">
          <div
            className="grid bg-white shadow-md"
            style={{
              aspectRatio: `${w} / ${h}`,
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
              width: `min(100%, ${(20 * w) / h}rem)`,
            }}
          >
            {first.map((b) => (
              // biome-ignore lint/performance/noImgElement: generated SVG preview
              // eslint-disable-next-line @next/next/no-img-element
              <img
                alt="Prévia da reserva impressa"
                className="size-full"
                key={b.tid}
                src={svgUrl(cardSvg(b, opts))}
              />
            ))}
          </div>
        </div>

        <section className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">Tamanho do papel</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PAPER_SIZES.map((s) => (
              <Choice
                key={s.id}
                on={p.paper === s.id}
                onClick={() => set({ paper: s.id })}
              >
                {s.label}
              </Choice>
            ))}
            <Choice on={!preset} onClick={() => set({ paper: "custom" })}>
              Outro tamanho
            </Choice>
          </div>
          {preset ? null : (
            <div className="flex gap-3">
              <MmInput
                label="Largura (mm)"
                onChange={(n) => set({ w: n })}
                value={p.w}
              />
              <MmInput
                label="Altura (mm)"
                onChange={(n) => set({ h: n })}
                value={p.h}
              />
            </div>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">Impressora</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Choice on={p.ink === "gold"} onClick={() => set({ ink: "gold" })}>
              Colorida · borda dourada
            </Choice>
            <Choice
              on={p.ink === "black"}
              onClick={() => set({ ink: "black" })}
            >
              Térmica · só preto
            </Choice>
          </div>
          <p className="text-muted-foreground text-xs">
            Impressoras térmicas não têm tinta: o dourado só sai em impressora
            colorida ou em papel que já seja dourado.
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="font-medium text-sm">O que aparece</h3>
          <p className="text-muted-foreground text-xs">
            O logo, o nome e o horário aparecem sempre.
          </p>
          <Toggle
            label="Número de pessoas"
            on={p.showGuests}
            onChange={(v) => set({ showGuests: v })}
          />
          <Toggle
            label="Número da mesa"
            on={p.showTable}
            onChange={(v) => set({ showTable: v })}
          />
          <Toggle
            label="Data"
            on={p.showDate}
            onChange={(v) => set({ showDate: v })}
          />
          <Toggle
            label="Observação do cliente"
            on={p.showNote}
            onChange={(v) => set({ showNote: v })}
          />
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-medium text-sm">Reservas</h3>
            <button
              className="text-sm underline underline-offset-2"
              onClick={() =>
                setSkip(skip.size ? new Set() : new Set(list.map((b) => b.tid)))
              }
              type="button"
            >
              {skip.size ? "Marcar todas" : "Desmarcar todas"}
            </button>
          </div>
          <ul className="divide-y rounded-lg border">
            {list.map((b) => (
              <li key={b.tid}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                  <input
                    checked={!skip.has(b.tid)}
                    className="size-4 accent-primary"
                    onChange={(e) => {
                      const next = new Set(skip);
                      if (e.target.checked) {
                        next.delete(b.tid);
                      } else {
                        next.add(b.tid);
                      }
                      setSkip(next);
                    }}
                    type="checkbox"
                  />
                  <span className="tabular-nums">{b.time}</span>
                  <span className="min-w-0 flex-1 truncate" translate="no">
                    {b.guest || "—"}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {b.covers}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="flex flex-col gap-2 border-t p-4">
        {note ? <p className="text-destructive text-sm">{note}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!ready}
            onClick={() => printDocument(printHtml(chosen, opts, paper))}
          >
            <Icon className="size-4" name="IconPrinter" />
            {`Imprimir ${chosen.length} reservas`}
          </Button>
          <Button disabled={!ready} onClick={savePdf} variant="outline">
            <Icon className="size-4" name="IconFileDownload" />
            {busy ? "Gerando…" : "PDF para o app da impressora"}
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          {`${chosen.length} reservas em ${sheets} folhas.`}
        </p>
        <p className="text-muted-foreground text-xs">
          Na janela de impressão, escolha a sua impressora e o mesmo tamanho de
          papel, com escala 100%.
        </p>
      </div>
    </>
  );
}

/** Button that opens the print panel for the day's active reservations. */
export function ReservationsPrint({
  company,
  day,
  bookings,
}: {
  company: string;
  day: string;
  bookings: MirrorBooking[];
}) {
  const [open, setOpen] = useState(false);
  const list = bookings.filter(isActive);
  return (
    <>
      <Button
        disabled={!list.length}
        onClick={() => setOpen(true)}
        size="sm"
        variant="outline"
      >
        <Icon className="size-4" name="IconPrinter" />
        Imprimir reservas
      </Button>
      <Sheet onOpenChange={setOpen} open={open}>
        <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:w-[520px] data-[side=right]:sm:max-w-[520px]">
          <SheetHeader>
            <SheetTitle>Imprimir reservas</SheetTitle>
            <SheetDescription>
              Todas as reservas do dia de uma vez, no papel que você escolher.
            </SheetDescription>
          </SheetHeader>
          <PrintPanel company={company} day={day} key={day} list={list} />
        </SheetContent>
      </Sheet>
    </>
  );
}
