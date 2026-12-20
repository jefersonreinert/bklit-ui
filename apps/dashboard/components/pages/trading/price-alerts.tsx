"use client";

import { useEffect, useRef, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Icon } from "@/lib/icons";
import {
  addAlert,
  getAlerts,
  type PriceAlert,
  removeAlert,
  updateAlerts,
  useAlerts,
} from "@/lib/markets/chart-extras";
import { formatPx } from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import { toast } from "./chart-menus";

/**
 * Price alerts (on this device): created from the chart's right-click menu,
 * a drawing's menu or this list; drawn as dashed lines on the chart; they
 * fire once when the price crosses them (toast, system notification, beep).
 */

export function createAlert(
  symbol: string,
  label: string,
  price: number,
  current: number | undefined,
  digits: number
) {
  const dir: PriceAlert["dir"] =
    current === undefined || price >= current ? "above" : "below";
  addAlert({ symbol, label, price, dir });
  toast(
    `Alerta criado: ${label} ${dir === "above" ? "≥" : "≤"} ${formatPx(price, digits)}`,
    "ok"
  );
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    Notification.requestPermission().catch(() => undefined);
  }
}

function beep() {
  try {
    const ctx = new AudioContext();
    const play = (at: number, f: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = "sine";
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + 0.3);
    };
    play(0, 880);
    play(0.28, 1175);
    setTimeout(() => ctx.close(), 1000);
  } catch {
    // no audio
  }
}

/** Fires the alerts whose price was crossed. `prices`: symbol → last price. */
export function useAlertWatcher(
  prices: Record<string, number | undefined>,
  onOpen?: (symbol: string) => void
) {
  const openRef = useRef(onOpen);
  openRef.current = onOpen;
  useEffect(() => {
    const fired: PriceAlert[] = [];
    for (const a of getAlerts()) {
      if (a.firedAt) {
        continue;
      }
      const p = prices[a.symbol];
      if (p === undefined || !Number.isFinite(p)) {
        continue;
      }
      if ((a.dir === "above" && p >= a.price) || (a.dir === "below" && p <= a.price)) {
        fired.push(a);
      }
    }
    if (fired.length === 0) {
      return;
    }
    const ids = new Set(fired.map((a) => a.id));
    updateAlerts((l) =>
      l.map((a) => (ids.has(a.id) ? { ...a, firedAt: Date.now() } : a))
    );
    beep();
    for (const a of fired) {
      const text = `${a.label} ${a.dir === "above" ? "subiu até" : "caiu até"} ${a.price}`;
      toast(`🔔 ${text}`, "warn", onOpen ? { label: "Ver", onClick: () => openRef.current?.(a.symbol) } : undefined, 8000);
      try {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification("Alerta de preço · Casa Brasa", { body: text });
        }
      } catch {
        // notifications unavailable
      }
    }
  }, [prices, onOpen]);
}

export function AlertsSheet({
  open,
  onClose,
  symbol,
  label,
  price,
  digits,
  onOpenSymbol,
}: {
  open: boolean;
  onClose: () => void;
  symbol: string;
  label: string;
  price: number | undefined;
  digits: number;
  onOpenSymbol: (s: string) => void;
}) {
  const list = useAlerts();
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open && price !== undefined) {
      setValue(price.toFixed(digits));
    }
  }, [open, price, digits]);
  const active = list.filter((a) => !a.firedAt);
  const fired = list.filter((a) => a.firedAt).sort((a, b) => (b.firedAt ?? 0) - (a.firedAt ?? 0));
  const num = Number(value.replace(",", "."));
  const add = () => {
    if (!Number.isFinite(num) || num <= 0) {
      return;
    }
    createAlert(symbol, label, num, price, digits);
    if (note.trim()) {
      updateAlerts((l) => {
        const last = l.at(-1);
        return last ? [...l.slice(0, -1), { ...last, note: note.trim() }] : l;
      });
    }
    setNote("");
  };
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={open}>
      <SheetContent className="chart-menu w-full gap-0 p-0 sm:max-w-md" side="right">
        <SheetHeader className="border-b px-5 py-4">
          <SheetTitle className="flex items-center gap-2">
            <Icon className="size-5" name="IconBell" />
            Alertas de preço
          </SheetTitle>
        </SheetHeader>
        <div className="space-y-3 border-b px-5 py-4">
          <p className="text-muted-foreground text-xs">
            Novo alerta para <b className="text-foreground">{label}</b>
            {price !== undefined ? ` · agora ${formatPx(price, digits)}` : ""}
          </p>
          <div className="flex gap-2">
            <input
              className="h-9 min-w-0 flex-1 rounded-lg border bg-transparent px-3 text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring"
              inputMode="decimal"
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && add()}
              placeholder="Preço"
              value={value}
            />
            <button
              className="h-9 rounded-lg bg-foreground px-4 font-medium text-background text-sm disabled:opacity-40"
              disabled={!Number.isFinite(num) || num <= 0}
              onClick={add}
              type="button"
            >
              Criar
            </button>
          </div>
          <input
            className="h-9 w-full rounded-lg border bg-transparent px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
            onChange={(e) => setNote(e.target.value)}
            placeholder="Nota (opcional): rompimento, alvo…"
            value={note}
          />
          {price !== undefined ? (
            <div className="flex flex-wrap gap-1.5">
              {[-1, -0.5, 0.5, 1].map((p) => (
                <button
                  className="rounded-full border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  key={p}
                  onClick={() => setValue((price * (1 + p / 100)).toFixed(digits))}
                  type="button"
                >
                  {p > 0 ? "+" : ""}
                  {p}%
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          <Section title={`Ativos (${active.length})`}>
            {active.length === 0 ? (
              <p className="px-3 py-4 text-center text-muted-foreground text-sm">
                Nenhum alerta. Clique com o botão direito no gráfico para criar no preço do cursor.
              </p>
            ) : (
              active.map((a) => (
                <Row a={a} key={a.id} onOpen={() => { onOpenSymbol(a.symbol); onClose(); }} />
              ))
            )}
          </Section>
          {fired.length > 0 ? (
            <Section
              action={
                <button
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                  onClick={() => updateAlerts((l) => l.filter((a) => !a.firedAt))}
                  type="button"
                >
                  Limpar histórico
                </button>
              }
              title={`Disparados (${fired.length})`}
            >
              {fired.map((a) => (
                <Row a={a} key={a.id} onOpen={() => { onOpenSymbol(a.symbol); onClose(); }} />
              ))}
            </Section>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between px-3 pt-2 pb-1">
        <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
          {title}
        </span>
        {action}
      </div>
      {children}
    </div>
  );
}

function Row({ a, onOpen }: { a: PriceAlert; onOpen: () => void }) {
  return (
    <div className={cn("group flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-muted/60", a.firedAt && "opacity-60")}>
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full text-[13px]",
          a.dir === "above" ? "bg-emerald-500/15 text-emerald-600" : "bg-red-500/15 text-red-600"
        )}
      >
        {a.dir === "above" ? "↑" : "↓"}
      </span>
      <button className="min-w-0 flex-1 text-left" onClick={onOpen} type="button">
        <span className="block truncate font-medium text-sm">
          {a.label} {a.dir === "above" ? "≥" : "≤"} {a.price}
        </span>
        <span className="block truncate text-[11px] text-muted-foreground">
          {a.note ? `${a.note} · ` : ""}
          {a.firedAt
            ? `disparou ${new Date(a.firedAt).toLocaleString("pt-BR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
            : `criado ${new Date(a.createdAt).toLocaleDateString("pt-BR", { day: "numeric", month: "short" })}`}
        </span>
      </button>
      <button
        aria-label="Remover alerta"
        className="flex size-7 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-background hover:text-destructive group-hover:opacity-100"
        onClick={() => removeAlert(a.id)}
        type="button"
      >
        <Icon className="size-4" name="IconTrashCan" />
      </button>
    </div>
  );
}
