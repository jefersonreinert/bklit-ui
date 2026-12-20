"use client";

import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Icon } from "@/lib/icons";
import {
  toggleToolFav,
  updateToolFavs,
  useToolFavs,
} from "@/lib/markets/chart-extras";
import { cn } from "@/lib/utils";
import type { DrawToolType } from "./mt5/tv/drawing-engine";
import { DRAWING_ICONS } from "./mt5/tv/drawing-icons";

export const TOOLS: { type: DrawToolType; label: string; icon: string }[] = [
  { type: "trendline", label: "Linha de tendência", icon: "Trend Line" },
  { type: "ray", label: "Raio", icon: "Ray" },
  { type: "extendedline", label: "Linha estendida", icon: "Extended Line" },
  { type: "hline", label: "Linha horizontal", icon: "Horizontal Line" },
  { type: "hray", label: "Raio horizontal", icon: "Horizontal Ray" },
  { type: "vline", label: "Linha vertical", icon: "Vertical Line" },
  { type: "crossline", label: "Cruz", icon: "Cross Line" },
  { type: "arrow", label: "Seta", icon: "Arrow" },
  {
    type: "parallel_channel",
    label: "Canal paralelo",
    icon: "Parallel Channel",
  },
  { type: "rectangle", label: "Retângulo", icon: "Rectangle" },
  { type: "fibonacci", label: "Fibonacci", icon: "Fib Retracement" },
  { type: "measure", label: "Medir", icon: "Price Range" },
  { type: "text", label: "Texto", icon: "Text" },
  { type: "price_label", label: "Etiqueta de preço", icon: "Price Label" },
];

/** Tool name in Portuguese. */
export const toolLabel = (type: DrawToolType) =>
  TOOLS.find((t) => t.type === type)?.label ?? type;

interface ToolActions {
  active: DrawToolType | null;
  onPick: (t: DrawToolType | null) => void;
  hidden: boolean;
  onToggleHidden: () => void;
  onClear: () => void;
  count: number;
  /** Every drawing locked (desktop rail) */
  locked?: boolean;
  onToggleLock?: () => void;
}

// v2: docked by default, like TradingView (v1 saved a floating spot)
const RAIL_KEY = "casa-brasa.tool-rail.v2";
const RAIL_W = 44;

type RailPos = { x: number; y: number } | null;

/**
 * Where the desktop rail is, saved on this device: null = docked on the
 * chart's left edge (default), or a spot where it floats over the chart.
 */
function useRailPosition() {
  const [pos, setPos] = useState<RailPos>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem(RAIL_KEY) ?? "null"
      ) as RailPos;
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        setPos(saved);
      }
    } catch {
      // keep it docked
    }
  }, []);
  const save = (p: RailPos) => {
    setPos(p);
    try {
      localStorage.setItem(RAIL_KEY, JSON.stringify(p));
    } catch {
      // private mode
    }
  };
  return [pos, setPos, save] as const;
}

/** Six dots: the handle that moves the rail. */
function Grip({
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onDoubleClick,
  dragging,
}: {
  onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onDoubleClick: () => void;
  dragging: boolean;
}) {
  return (
    <button
      aria-label="Mover barra de ferramentas"
      className={cn(
        "flex h-5 w-8 shrink-0 touch-none items-center justify-center rounded text-(--rail-ink)/40 transition-colors hover:bg-(--rail-ink)/10 hover:text-(--rail-ink)",
        dragging ? "cursor-grabbing text-(--rail-ink)" : "cursor-grab"
      )}
      onDoubleClick={onDoubleClick}
      onPointerCancel={onPointerUp}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      title="Arraste para soltar a barra sobre o gráfico · duplo clique para encaixar de volta"
      type="button"
    >
      <svg aria-hidden="true" className="size-3.5" fill="currentColor" viewBox="0 0 16 16">
        <circle cx="5.5" cy="3.5" r="1.25" />
        <circle cx="10.5" cy="3.5" r="1.25" />
        <circle cx="5.5" cy="8" r="1.25" />
        <circle cx="10.5" cy="8" r="1.25" />
        <circle cx="5.5" cy="12.5" r="1.25" />
        <circle cx="10.5" cy="12.5" r="1.25" />
      </svg>
    </button>
  );
}

/**
 * Vertical drawing toolbar: black with light icons, beige in the beige theme (--rail-bg / --rail-ink in globals.css). On desktop
 * (`movable`) it is docked on the chart's left edge like TradingView;
 * dragging its handle lets it float over the chart, a double click docks
 * it again. On phones it floats on the left over the chart.
 */
export function ToolRail({
  active,
  onPick,
  hidden,
  onToggleHidden,
  onClear,
  count,
  locked = false,
  onToggleLock,
  floating = false,
  movable = false,
}: ToolActions & { floating?: boolean; movable?: boolean }) {
  const [pos, setPos, savePos] = useRailPosition();
  const [dragging, setDragging] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);
  const grab = useRef<{ dx: number; dy: number } | null>(null);

  const place = (clientX: number, clientY: number) => {
    const rail = railRef.current;
    const box = rail?.offsetParent?.getBoundingClientRect();
    if (!(rail && box && grab.current)) {
      return null;
    }
    const x = Math.min(
      Math.max(0, clientX - box.left - grab.current.dx),
      Math.max(0, box.width - rail.offsetWidth)
    );
    const y = Math.min(
      Math.max(0, clientY - box.top - grab.current.dy),
      Math.max(0, box.height - 120)
    );
    return { x: Math.round(x), y: Math.round(y) };
  };

  const onGripDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const rail = railRef.current;
    if (e.button !== 0 || !rail) {
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = rail.getBoundingClientRect();
    grab.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    setDragging(true);
  };
  const onGripMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const p = place(e.clientX, e.clientY);
    // A docked rail comes off only after a real drag (not a click)
    if (p && (pos || Math.abs(p.x) + Math.abs(p.y) > 6)) {
      setPos(p);
    }
  };
  const onGripUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!grab.current) {
      return;
    }
    grab.current = null;
    setDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
    if (pos) {
      savePos(pos);
    }
  };

  const favs = useToolFavs();
  const floatingDesktop = movable && pos !== null;
  const docked = movable && pos === null;

  return (
    <div
      className={cn(
        "no-scrollbar shrink-0 flex-col items-center gap-0.5 overflow-y-auto bg-(--rail-bg) py-1.5 text-(--rail-ink)",
        floating &&
          "absolute top-2 bottom-2 left-2 z-30 flex w-11 rounded-xl border border-(--rail-ink)/10 shadow-[0_12px_32px_rgba(0,0,0,0.35)] md:hidden",
        floatingDesktop &&
          "absolute z-30 hidden rounded-xl border border-(--rail-ink)/10 shadow-[0_12px_32px_rgba(0,0,0,0.35)] md:flex",
        dragging && "shadow-[0_20px_48px_rgba(0,0,0,0.5)]",
        docked && "hidden w-12 border-(--rail-ink)/10 border-r md:flex",
        !(floating || movable) && "hidden w-11 border-(--rail-ink)/10 border-r md:flex"
      )}
      data-tip-side="right"
      ref={railRef}
      style={
        floatingDesktop && pos
          ? {
              left: `min(${pos.x}px, calc(100% - ${RAIL_W}px))`,
              top: `${pos.y}px`,
              width: `${RAIL_W}px`,
              maxHeight: `calc(100% - ${pos.y}px - 8px)`,
            }
          : undefined
      }
    >
      {movable ? (
        <Grip
          dragging={dragging}
          onDoubleClick={() => savePos(null)}
          onPointerDown={onGripDown}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
        />
      ) : null}
      <RailButton
        active={active === null}
        label="Cursor"
        onClick={() => onPick(null)}
      >
        <Icon className="size-[18px]" name="IconCursor1" />
      </RailButton>
      <span className="my-1 h-px w-6 shrink-0 bg-(--rail-ink)/15" />
      {TOOLS.map((t) => (
        <RailButton
          active={active === t.type}
          fav={favs.tools.includes(t.type)}
          key={t.type}
          label={`${t.label}${favs.tools.includes(t.type) ? " ★" : ""} · botão direito: favorito`}
          onClick={() => onPick(active === t.type ? null : t.type)}
          onContextMenu={() => toggleToolFav(t.type)}
        >
          {DRAWING_ICONS[t.icon]}
        </RailButton>
      ))}
      <RailButton
        active={favs.bar}
        label={favs.bar ? "Esconder barra de favoritos" : "Mostrar barra de favoritos"}
        onClick={() => updateToolFavs((f) => ({ ...f, bar: !f.bar }))}
      >
        <Icon className="size-[18px]" name="IconStar" />
      </RailButton>
      <span className="my-1 h-px w-6 shrink-0 bg-(--rail-ink)/15" />
      <RailButton
        active={hidden}
        disabled={count === 0}
        label={hidden ? "Mostrar desenhos" : "Ocultar desenhos"}
        onClick={onToggleHidden}
      >
        <Icon
          className="size-[18px]"
          name={hidden ? "IconEyeClosed" : "IconEyeOpen"}
        />
      </RailButton>
      {onToggleLock ? (
        <RailButton
          active={locked}
          disabled={count === 0}
          label={
            locked ? "Desbloquear todos os desenhos" : "Bloquear todos os desenhos"
          }
          onClick={onToggleLock}
        >
          <Icon className="size-[18px]" name="IconLock" />
        </RailButton>
      ) : null}
      <RailButton
        disabled={count === 0}
        label="Apagar todos os desenhos"
        onClick={onClear}
      >
        <Icon className="size-[18px]" name="IconTrashCan" />
      </RailButton>
    </div>
  );
}

function RailButton({
  active,
  label,
  onClick,
  onContextMenu,
  disabled,
  fav,
  children,
}: {
  active?: boolean;
  label: string;
  onClick: () => void;
  onContextMenu?: () => void;
  disabled?: boolean;
  fav?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onContextMenu={
        onContextMenu
          ? (e) => {
              e.preventDefault();
              onContextMenu();
            }
          : undefined
      }
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "relative flex size-8 shrink-0 items-center justify-center rounded-md text-(--rail-ink)/75 transition-colors hover:bg-(--rail-ink)/10 hover:text-(--rail-ink) disabled:opacity-30 disabled:hover:bg-transparent [&>svg]:size-[18px]",
        active && "bg-(--rail-ink) text-(--rail-bg) hover:bg-(--rail-ink)/90 hover:text-(--rail-bg)"
      )}
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
      {fav ? (
        <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-amber-400" />
      ) : null}
    </button>
  );
}

/**
 * Floating bar with the favourite drawing tools (TradingView's favourites
 * toolbar). Drag it by its grip; the spot is remembered on this device.
 */
export function FavoritesBar({
  active,
  onPick,
}: {
  active: DrawToolType | null;
  onPick: (t: DrawToolType | null) => void;
}) {
  const favs = useToolFavs();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null);
  const [pos, setPos] = useState(favs.pos);
  useEffect(() => setPos(favs.pos), [favs.pos]);
  if (!favs.bar || favs.tools.length === 0) {
    return null;
  }
  const size = () => {
    const parent = box.current?.parentElement;
    const self = box.current;
    return parent && self
      ? {
          w: Math.max(1, parent.clientWidth - self.offsetWidth),
          h: Math.max(1, parent.clientHeight - self.offsetHeight),
        }
      : null;
  };
  const clamp = (v: number) => Math.min(Math.max(v, 0), 1);
  return (
    <div
      className="absolute z-30 hidden items-center gap-0.5 rounded-xl border border-(--rail-ink)/10 bg-(--rail-bg) p-1 text-(--rail-ink) shadow-[0_10px_28px_rgba(0,0,0,0.3)] md:flex"
      ref={box}
      style={{
        left: `${pos.x * 100}%`,
        top: `${pos.y * 100}%`,
        transform: `translate(${-pos.x * 100}%, ${-pos.y * 100}%)`,
      }}
    >
      <button
        aria-label="Mover barra de favoritos"
        className="flex h-8 w-4 cursor-grab touch-none items-center justify-center text-(--rail-ink)/40 hover:text-(--rail-ink) active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, from: pos };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          const s = size();
          if (d && s) {
            setPos({
              x: clamp(d.from.x + (e.clientX - d.x) / s.w),
              y: clamp(d.from.y + (e.clientY - d.y) / s.h),
            });
          }
        }}
        onPointerUp={() => {
          if (drag.current) {
            drag.current = null;
            updateToolFavs((f) => ({ ...f, pos }));
          }
        }}
        title="Arraste para mover"
        type="button"
      >
        <svg aria-hidden="true" className="size-3" fill="currentColor" viewBox="0 0 8 16">
          <circle cx="2" cy="4" r="1.2" />
          <circle cx="6" cy="4" r="1.2" />
          <circle cx="2" cy="8" r="1.2" />
          <circle cx="6" cy="8" r="1.2" />
          <circle cx="2" cy="12" r="1.2" />
          <circle cx="6" cy="12" r="1.2" />
        </svg>
      </button>
      {favs.tools.map((type) => {
        const t = TOOLS.find((x) => x.type === type);
        if (!t) {
          return null;
        }
        return (
          <RailButton
            active={active === type}
            key={type}
            label={`${t.label} · botão direito: tirar dos favoritos`}
            onClick={() => onPick(active === type ? null : type)}
            onContextMenu={() => toggleToolFav(type)}
          >
            {DRAWING_ICONS[t.icon]}
          </RailButton>
        );
      })}
    </div>
  );
}

/** Mobile: tools in a bottom sheet. */
export function ToolsSheet({
  open,
  onClose,
  ...actions
}: ToolActions & { open: boolean; onClose: () => void }) {
  const pick = (t: DrawToolType | null) => {
    actions.onPick(t);
    onClose();
  };
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={open}>
      <SheetContent
        className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-3xl pb-[env(safe-area-inset-bottom)] md:mx-auto md:max-w-lg"
        side="bottom"
      >
        <SheetHeader>
          <SheetTitle>Ferramentas de desenho</SheetTitle>
        </SheetHeader>
        <div className="grid grid-cols-4 gap-1 px-3 pb-3">
          {TOOLS.map((t) => (
            <button
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-xl px-1 py-3 text-center text-[11px] text-muted-foreground leading-tight active:bg-muted [&>span>svg]:size-6",
                actions.active === t.type &&
                  "bg-draw-accent/20 text-draw-icon ring-1 ring-draw-accent ring-inset"
              )}
              key={t.type}
              onClick={() => pick(t.type)}
              type="button"
            >
              <span>{DRAWING_ICONS[t.icon]}</span>
              {t.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 border-t p-3">
          <button
            className="flex items-center justify-center gap-2 rounded-xl bg-muted py-3 text-sm disabled:opacity-40"
            disabled={actions.count === 0}
            onClick={() => {
              actions.onToggleHidden();
              onClose();
            }}
            type="button"
          >
            <Icon
              className="size-4"
              name={actions.hidden ? "IconEyeOpen" : "IconEyeClosed"}
            />
            {actions.hidden ? "Mostrar" : "Ocultar"} desenhos
          </button>
          <button
            className="flex items-center justify-center gap-2 rounded-xl bg-muted py-3 text-destructive text-sm disabled:opacity-40"
            disabled={actions.count === 0}
            onClick={() => {
              actions.onClear();
              onClose();
            }}
            type="button"
          >
            <Icon className="size-4" name="IconTrashCan" />
            Apagar todos ({actions.count})
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
