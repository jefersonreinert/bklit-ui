"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Side } from "@/lib/journal/lot";
import { openOrder, setDraft } from "@/lib/journal/quick-trade";
import { useToolFavs } from "@/lib/markets/chart-extras";
import { parseTimeframe } from "@/lib/markets/timeframe";
import { addTfFavorite, formatPx, TIMEFRAMES } from "@/lib/markets/trading";
import { cn } from "@/lib/utils";
import {
  ChartToasts,
  chartSnapshot,
  copyBlob,
  downloadBlob,
  FloatingMenu,
  type MenuEntry,
  toast,
} from "./chart-menus";
import type { ChartPointer } from "./mt5/tv/drawing-layer";
import {
  type Drawing,
  type DrawToolType,
  themedStyle,
} from "./mt5/tv/drawing-engine";
import { createAlert } from "./price-alerts";
import { toolLabel } from "./trading-tools";

/**
 * Right-click menus of the chart (TradingView style) and the chart's
 * keyboard: on empty chart the price under the cursor drives the actions
 * (line, label, alert, limit order there); on a drawing, its own menu
 * (order, clone, copy, lock, hide, alert, settings, remove).
 */

/** Copied drawing, shared between charts of this tab. */
let clipboard: Drawing | null = null;

export interface ChartMenuArgs {
  symbol: string;
  label: string;
  digits: number;
  price: number | undefined;
  drawings: Drawing[];
  change: (d: Drawing[]) => void;
  select: (id: string | null) => void;
  hidden: boolean;
  setHidden: (h: boolean) => void;
  onDrawSettings: () => void;
  onChartSettings: () => void;
  onGoTo: () => void;
  onResetView: () => void;
  onAlerts: () => void;
  onPickTool: (t: DrawToolType | null) => void;
  /** Element around the chart (snapshot) */
  box: RefObject<HTMLElement | null>;
}

const newDrawing = (type: DrawToolType, price: number, time: number): Drawing => ({
  id: crypto.randomUUID(),
  type,
  points: [{ price, index: time }],
  style: themedStyle(),
  visible: true,
  locked: false,
});

export function useChartMenu(a: ChartMenuArgs) {
  const [at, setAt] = useState<ChartPointer | null>(null);
  const close = useCallback(() => setAt(null), []);
  const px = (p: number) => formatPx(p, a.digits);

  const snapshot = async (mode: "download" | "copy") => {
    const box = a.box.current;
    if (!box) {
      return;
    }
    try {
      const blob = await chartSnapshot(box, `${a.label} · ${a.symbol}`);
      if (mode === "copy") {
        await copyBlob(blob);
        toast("Imagem do gráfico copiada", "ok");
      } else {
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
        downloadBlob(blob, `${a.label}-${stamp}.png`);
        toast("Imagem do gráfico salva", "ok");
      }
    } catch (e) {
      toast(`Não foi possível gerar a imagem: ${e instanceof Error ? e.message : e}`, "warn");
    }
  };

  const limitAt = (side: Side, price: number) => {
    openOrder(side);
    const market = a.price;
    const buy = side === "buy";
    // Buy below the market = limit, above = stop; the reverse for a sale
    const type = market === undefined || buy === price < market ? "limit" : "stop";
    setDraft({ type, pendingPrice: price });
  };

  const chartEntries = (p: ChartPointer): MenuEntry[] => {
    const all = a.drawings;
    const locked = all.length > 0 && all.every((d) => d.locked);
    return [
      { kind: "label", label: `${a.label} · ${px(p.price)}` },
      { label: "Redefinir visão do gráfico", icon: "IconArrowsRepeatCircle", hint: "Alt+R", onClick: a.onResetView },
      {
        label: `Copiar preço ${px(p.price)}`,
        icon: "IconSquareBehindSquare1",
        onClick: () => {
          navigator.clipboard.writeText(p.price.toFixed(a.digits)).then(() => toast("Preço copiado", "ok"));
        },
      },
      { kind: "sep" },
      {
        label: `Criar alerta em ${px(p.price)}`,
        icon: "IconBell",
        hint: "Alt+A",
        onClick: () => createAlert(a.symbol, a.label, p.price, a.price, a.digits),
      },
      {
        label: `Linha horizontal em ${px(p.price)}`,
        icon: "IconMinusLarge",
        hint: "Alt+H",
        onClick: () => a.change([...all, newDrawing("hline", p.price, p.time)]),
      },
      {
        label: `Etiqueta de preço em ${px(p.price)}`,
        icon: "IconTag",
        onClick: () => a.change([...all, newDrawing("price_label", p.price, p.time)]),
      },
      {
        label: "Linha vertical aqui",
        icon: "IconLineHeight",
        onClick: () => a.change([...all, newDrawing("vline", p.price, p.time)]),
      },
      { kind: "sep" },
      {
        label: `Comprar ${a.price !== undefined && p.price > a.price ? "stop" : "limite"} ${px(p.price)}`,
        icon: "IconArrowUp",
        onClick: () => limitAt("buy", p.price),
      },
      {
        label: `Vender ${a.price !== undefined && p.price < a.price ? "stop" : "limite"} ${px(p.price)}`,
        icon: "IconArrowDown",
        onClick: () => limitAt("sell", p.price),
      },
      { kind: "sep" },
      {
        label: "Desenhos",
        icon: "IconPencil",
        submenu: [
          {
            label: "Colar desenho",
            icon: "IconClipboard",
            hint: "Ctrl+V",
            disabled: !clipboard,
            onClick: () => paste(p.price),
          },
          {
            label: a.hidden ? "Mostrar desenhos" : "Ocultar desenhos",
            icon: a.hidden ? "IconEyeOpen" : "IconEyeClosed",
            disabled: all.length === 0,
            onClick: () => a.setHidden(!a.hidden),
          },
          {
            label: locked ? "Destravar desenhos" : "Travar desenhos",
            icon: "IconLock",
            disabled: all.length === 0,
            onClick: () => a.change(all.map((d) => ({ ...d, locked: !locked }))),
          },
          {
            label: `Remover ${all.length} desenhos`,
            icon: "IconTrashCan",
            danger: true,
            disabled: all.length === 0,
            onClick: () => {
              const before = all;
              a.change([]);
              toast(`${before.length} desenhos removidos`, "info", {
                label: "Desfazer",
                onClick: () => a.change(before),
              });
            },
          },
        ],
      },
      { label: "Ir para data…", icon: "IconCalendarClock", hint: "Alt+G", onClick: a.onGoTo },
      { label: "Alertas de preço…", icon: "IconClockAlert", onClick: a.onAlerts },
      {
        label: "Imagem do gráfico",
        icon: "IconCamera1",
        submenu: [
          { label: "Baixar PNG", icon: "IconFileDownload", hint: "Alt+S", onClick: () => snapshot("download") },
          { label: "Copiar imagem", icon: "IconSquareBehindSquare1", hint: "Ctrl+Shift+S", onClick: () => snapshot("copy") },
        ],
      },
      { kind: "sep" },
      { label: "Configurações…", icon: "IconSettingsGear1", onClick: a.onChartSettings },
    ];
  };

  const drawingEntries = (d: Drawing, p: ChartPointer): MenuEntry[] => {
    const all = a.drawings;
    const i = all.findIndex((x) => x.id === d.id);
    const move = (to: number) => {
      const rest = all.filter((x) => x.id !== d.id);
      rest.splice(Math.max(0, Math.min(rest.length, to)), 0, d);
      a.change(rest);
    };
    const patch = (partial: Partial<Drawing>) =>
      a.change(all.map((x) => (x.id === d.id ? { ...x, ...partial } : x)));
    const level = d.type === "hline" || d.type === "hray" || d.type === "price_label";
    const levelPrice = d.points[0]?.price ?? p.price;
    const sameType = all.filter((x) => x.type === d.type);
    return [
      { kind: "label", label: toolLabel(d.type) },
      {
        label: "Ordem visual",
        icon: "IconLayersThree",
        submenu: [
          { label: "Trazer para frente", disabled: i === all.length - 1, onClick: () => move(all.length) },
          { label: "Avançar uma camada", disabled: i === all.length - 1, onClick: () => move(i + 1) },
          { label: "Recuar uma camada", disabled: i === 0, onClick: () => move(i - 1) },
          { label: "Enviar para trás", disabled: i === 0, onClick: () => move(0) },
        ],
      },
      {
        label: "Clonar",
        icon: "IconSquareBehindSquare1",
        hint: "Ctrl+D",
        onClick: () => {
          const copy = { ...d, id: crypto.randomUUID(), points: d.points.map((q) => ({ ...q, price: q.price * 1.001 })) };
          a.change([...all, copy]);
          a.select(copy.id);
        },
      },
      {
        label: "Copiar",
        icon: "IconClipboard",
        hint: "Ctrl+C",
        onClick: () => {
          clipboard = d;
          toast("Desenho copiado · Ctrl+V cola em qualquer gráfico", "ok");
        },
      },
      { kind: "sep" },
      ...(level
        ? ([
            {
              label: `Alerta em ${px(levelPrice)}`,
              icon: "IconBell",
              onClick: () => createAlert(a.symbol, a.label, levelPrice, a.price, a.digits),
            },
            {
              label: `Copiar preço ${px(levelPrice)}`,
              icon: "IconSquareBehindSquare1",
              onClick: () => navigator.clipboard.writeText(levelPrice.toFixed(a.digits)).then(() => toast("Preço copiado", "ok")),
            },
            { kind: "sep" },
          ] as MenuEntry[])
        : []),
      { label: d.locked ? "Destravar" : "Travar", icon: "IconLock", onClick: () => patch({ locked: !d.locked }) },
      { label: "Ocultar", icon: "IconEyeClosed", onClick: () => { patch({ visible: false }); a.select(null); toast("Desenho oculto", "info", { label: "Mostrar", onClick: () => a.change(a.drawings.map((x) => (x.id === d.id ? { ...x, visible: true } : x))) }); } },
      { label: "Configurações…", icon: "IconSettingsGear1", onClick: a.onDrawSettings },
      { kind: "sep" },
      {
        label: "Remover",
        icon: "IconTrashCan",
        hint: "Del",
        danger: true,
        onClick: () => {
          a.change(all.filter((x) => x.id !== d.id));
          a.select(null);
        },
      },
      {
        label: `Remover todos: ${toolLabel(d.type)} (${sameType.length})`,
        icon: "IconTrashCan",
        danger: true,
        disabled: sameType.length < 2,
        onClick: () => {
          const before = all;
          a.change(all.filter((x) => x.type !== d.type));
          a.select(null);
          toast(`${sameType.length} desenhos removidos`, "info", { label: "Desfazer", onClick: () => a.change(before) });
        },
      },
    ];
  };

  const paste = (atPrice?: number) => {
    const src = clipboard;
    if (!src) {
      return;
    }
    const shift = atPrice !== undefined && src.points[0] ? atPrice - src.points[0].price : 0;
    const copy: Drawing = {
      ...src,
      id: crypto.randomUUID(),
      locked: false,
      visible: true,
      points: src.points.map((q) => ({ ...q, price: q.price + shift })),
    };
    a.change([...a.drawings, copy]);
    a.select(copy.id);
  };

  const ref = useRef({ a, paste, snapshot });
  ref.current = { a, paste, snapshot };

  const target = at?.drawingId ? a.drawings.find((d) => d.id === at.drawingId) : undefined;
  const node = (
    <>
      {at ? (
        <FloatingMenu
          entries={target ? drawingEntries(target, at) : chartEntries(at)}
          onClose={close}
          where={{ x: at.clientX, y: at.clientY }}
          width={target ? 248 : 268}
        />
      ) : null}
      <ChartToasts />
    </>
  );
  return { onContextMenu: setAt, node, ref };
}

type MenuRef = ReturnType<typeof useChartMenu>["ref"];

/**
 * Chart keyboard: type an interval (15, 4h, 1D…) + Enter; Alt+letters pick
 * a drawing tool; Alt+R resets the view; Ctrl+C/V/D copy, paste and clone
 * the selected drawing; Alt+S saves a snapshot.
 */
export function useChartKeys({
  menu,
  selected,
  onTf,
}: {
  menu: MenuRef;
  selected: Drawing | null;
  onTf: (id: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const favs = useToolFavs();
  const state = useRef({ typed, selected, onTf, favs });
  state.current = { typed, selected, onTf, favs };

  useEffect(() => {
    const ALT_TOOLS: Record<string, DrawToolType> = {
      t: "trendline",
      h: "hline",
      j: "hray",
      v: "vline",
      c: "crossline",
      f: "fibonacci",
      m: "measure",
      x: "text",
    };
    const bump = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setTyped(""), 3000);
    };
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable], [role=dialog], .xterm")) {
        return;
      }
      const { a, paste, snapshot } = menu.current;
      const s = state.current;
      const k = e.key.toLowerCase();
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const tool = ALT_TOOLS[k];
        if (tool) {
          e.preventDefault();
          a.onPickTool(tool);
          toast(`${toolLabel(tool)}: clique no gráfico`);
          return;
        }
        if (k === "r") {
          e.preventDefault();
          a.onResetView();
          return;
        }
        if (k === "g") {
          e.preventDefault();
          a.onGoTo();
          return;
        }
        if (k === "s") {
          e.preventDefault();
          snapshot("download");
          return;
        }
        if (k === "a" && a.price !== undefined) {
          e.preventDefault();
          createAlert(a.symbol, a.label, a.price, a.price, a.digits);
          return;
        }
        // Alt+1..9: favourite tools in order
        const n = Number(e.key);
        if (n >= 1 && n <= 9 && s.favs.tools[n - 1]) {
          e.preventDefault();
          a.onPickTool(s.favs.tools[n - 1] as DrawToolType);
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (k === "s" && e.shiftKey) {
          e.preventDefault();
          snapshot("copy");
          return;
        }
        if (k === "c" && s.selected && !window.getSelection()?.toString()) {
          clipboard = s.selected;
          toast("Desenho copiado", "ok");
          return;
        }
        if (k === "v" && clipboard) {
          e.preventDefault();
          paste();
          return;
        }
        if (k === "d" && s.selected) {
          e.preventDefault();
          const d = s.selected;
          const copy = { ...d, id: crypto.randomUUID(), points: d.points.map((q) => ({ ...q, price: q.price * 1.001 })) };
          a.change([...a.drawings, copy]);
          a.select(copy.id);
          return;
        }
        return;
      }
      if (e.altKey) {
        return;
      }
      // Interval typing
      if (/^[0-9]$/.test(e.key) || (s.typed && /^[smhdwtSMHDWT]$/.test(e.key))) {
        e.preventDefault();
        setTyped((t) => (t + e.key).slice(0, 6));
        bump();
        return;
      }
      if (s.typed && e.key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        setTyped((t) => t.slice(0, -1));
        bump();
        return;
      }
      if (s.typed && e.key === "Escape") {
        setTyped("");
        return;
      }
      if (s.typed && e.key === "Enter") {
        e.preventDefault();
        const id = resolveTf(s.typed);
        setTyped("");
        if (id) {
          s.onTf(id);
        } else {
          toast(`Intervalo inválido: ${s.typed}`, "warn");
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menu]);

  const preview = typed ? resolveTf(typed) : null;
  const node = typed ? (
    <div className="pointer-events-none absolute top-1/2 left-1/2 z-40 -translate-x-1/2 -translate-y-1/2 rounded-2xl border bg-popover/95 px-6 py-4 text-center shadow-2xl backdrop-blur">
      <div className="font-semibold text-3xl tabular-nums">{typed}</div>
      <div className={cn("mt-1 text-xs", preview ? "text-muted-foreground" : "text-destructive")}>
        {preview ? `Enter → ${preview}` : "intervalo inválido"}
      </div>
    </div>
  ) : null;
  return node;
}

/** "15" → 15m, "4h", "1d" → D, "60" → 1h, "100t" → 100T. */
function resolveTf(raw: string): string | null {
  let text = raw.trim();
  if (/^\d+$/.test(text)) {
    text = `${text}m`;
  }
  text = text.replace(/d$/, "D").replace(/w$/, "W").replace(/t$/, "T");
  const tf = parseTimeframe(text);
  if (!tf) {
    return null;
  }
  const preset = TIMEFRAMES.find(
    (t) => t.id === tf.id || (tf.id === "1D" && t.id === "D") || (tf.id === "1W" && t.id === "W") || (tf.id === "1M" && t.id === "M")
  );
  if (preset) {
    return preset.id;
  }
  addTfFavorite(tf.id);
  return tf.id;
}
