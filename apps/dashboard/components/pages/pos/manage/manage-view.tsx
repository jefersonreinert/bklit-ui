"use client";

import type { FunctionReturnType } from "convex/server";
import { type ReactNode, useEffect, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { Icon, type IconName } from "@/lib/icons";
import { useCompany, usePosQuery } from "@/lib/pos/store";

type PendingData = FunctionReturnType<typeof api.inv.pending>;

import { cn } from "@/lib/utils";
import { CountSection } from "../inventory/count";
import { InvoicesSection } from "../inventory/invoices";
import { ItemsSection } from "../inventory/items";
import { MovesSection } from "../inventory/moves";
import { PurchasingSection } from "../inventory/purchasing";
import { RecipesSection } from "../inventory/recipes";
import { RolloutSection } from "../inventory/rollout";
import { SalesSection, VarianceSection } from "../inventory/sales";
import { SetupSection } from "../inventory/setup";
import { FlyerAiSettingsView } from "../flyers/ai-settings";
import { FlyersSection } from "../flyers/gallery";
import { CARD, type InvOverview, useOverview } from "../inventory/shared";
import { useCan } from "../pos-auth";
import { ProductsView } from "../pos-products";
import { CocktailsSection } from "./cocktails";
import { EquipmentSection } from "./equipment";
import { PanelSection } from "./panel";
import { SuppliersSection } from "./suppliers";

/**
 * Gestão: everything behind the counter in one place — what is sold
 * (products), what is bought and counted (items), how one becomes the
 * other (technical sheets), who sells it (suppliers), buying, invoices,
 * counts and the reports. The panel lists what still needs someone.
 */

export type ManageSection =
  | "panel"
  | "products"
  | "items"
  | "recipes"
  | "cocktails"
  | "equipment"
  | "flyers"
  | "ai"
  | "suppliers"
  | "purchasing"
  | "invoices"
  | "count"
  | "moves"
  | "sales"
  | "variance"
  | "rollout"
  | "setup";

interface Entry {
  id: ManageSection;
  label: string;
  icon: IconName;
  stock?: boolean;
}

const GROUPS: { title: string; entries: Entry[] }[] = [
  {
    title: "Visão geral",
    entries: [
      {
        id: "panel",
        label: "Painel",
        icon: "IconLayoutDashboard",
        stock: true,
      },
    ],
  },
  {
    title: "Cadastros",
    entries: [
      { id: "products", label: "Produtos", icon: "IconTag" },
      { id: "items", label: "Itens de estoque", icon: "IconBox2", stock: true },
      {
        id: "recipes",
        label: "Fichas técnicas",
        icon: "IconCocktail",
        stock: true,
      },
      { id: "cocktails", label: "Cocktails", icon: "IconCocktail" },
      { id: "equipment", label: "Equipamentos", icon: "IconGlass" },
      { id: "flyers", label: "Flyers", icon: "IconNewspaper" },
      { id: "ai", label: "IA e chaves", icon: "IconSparklesSoft" },
      {
        id: "suppliers",
        label: "Fornecedores",
        icon: "IconTruck",
        stock: true,
      },
    ],
  },
  {
    title: "Compras",
    entries: [
      {
        id: "purchasing",
        label: "Pedidos",
        icon: "IconChecklist",
        stock: true,
      },
      {
        id: "invoices",
        label: "Invoices",
        icon: "IconReceiptBill",
        stock: true,
      },
    ],
  },
  {
    title: "Estoque",
    entries: [
      { id: "count", label: "Contagem", icon: "IconBarcode", stock: true },
      {
        id: "moves",
        label: "Movimentos",
        icon: "IconArrowsRepeat",
        stock: true,
      },
    ],
  },
  {
    title: "Análise",
    entries: [
      { id: "sales", label: "Vendas", icon: "IconLineChart2", stock: true },
      {
        id: "variance",
        label: "Variância",
        icon: "IconChartCompare",
        stock: true,
      },
    ],
  },
  {
    title: "Configuração",
    entries: [
      {
        id: "rollout",
        label: "Implantação",
        icon: "IconChecklist",
        stock: true,
      },
      { id: "setup", label: "Ajustes", icon: "IconSettingsGear1", stock: true },
    ],
  },
];

export function ManageView({ products = true }: { products?: boolean }) {
  const can = useCan();
  const company = useCompany();
  const canStock = can(["stock"]);
  const data = useOverview(company);
  const pending = usePosQuery(api.inv.pending, { company });
  const groups = GROUPS.map((g) => ({
    ...g,
    entries: g.entries.filter((e) => {
      if (e.id === "products" || e.id === "flyers" || e.id === "ai") {
        return (e.id !== "products" || products) && can(["products", "stock"]);
      }
      return !e.stock || canStock;
    }),
  })).filter((g) => g.entries.length);
  const all = groups.flatMap((g) => g.entries);
  const [picked, setPicked] = useState<ManageSection>(
    canStock ? "panel" : "products"
  );
  const [collapsed, setCollapsed] = useCollapsed();
  const [menuOpen, setMenuOpen] = useState(false);
  const section = all.some((e) => e.id === picked)
    ? picked
    : (all[0]?.id ?? "products");
  const current = all.find((e) => e.id === section);
  const currentGroup = groups.find((g) =>
    g.entries.some((e) => e.id === section)
  );
  const badges = badgeCounts(canStock ? pending : undefined);
  const open = (id: ManageSection) => {
    setPicked(id);
    setMenuOpen(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <DesktopSidebar
        badges={badges}
        collapsed={collapsed}
        groups={groups}
        onCollapse={setCollapsed}
        onPick={open}
        section={section}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SectionHeader
          badges={badges}
          current={current}
          group={currentGroup?.title}
          groups={groups}
          menuOpen={menuOpen}
          onMenu={setMenuOpen}
          onPick={open}
          section={section}
        />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <SectionBody data={data} onOpen={setPicked} section={section} />
        </main>
      </div>
    </div>
  );
}

interface MenuProps {
  groups: { title: string; entries: Entry[] }[];
  section: ManageSection;
  onPick: (id: ManageSection) => void;
  badges: Partial<Record<ManageSection, Badge>>;
}

/** Desktop: full-height side menu, collapsible to icons. */
function DesktopSidebar({
  collapsed,
  onCollapse,
  groups,
  section,
  onPick,
  badges,
}: MenuProps & { collapsed: boolean; onCollapse: (v: boolean) => void }) {
  const setCollapsed = onCollapse;
  const open = onPick;
  return (
    <aside
      className={cn(
        "hidden shrink-0 flex-col border-r bg-muted/30 transition-[width] duration-200 md:flex",
        collapsed ? "w-16" : "w-64"
      )}
    >
      <div
        className={cn(
          "flex h-14 shrink-0 items-center gap-2 border-b px-3",
          collapsed && "justify-center px-0"
        )}
      >
        {collapsed ? null : (
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-sm leading-tight">Gestão</p>
            <p className="truncate text-muted-foreground text-xs">
              Cadastros, compras e estoque
            </p>
          </div>
        )}
        <button
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => setCollapsed(!collapsed)}
          title={collapsed ? "Expandir menu" : "Recolher menu"}
          type="button"
        >
          <Icon
            className="size-4"
            name={collapsed ? "IconChevronRight" : "IconChevronLeft"}
          />
        </button>
      </div>
      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto p-2 py-3">
        <MenuGroups
          badges={badges}
          collapsed={collapsed}
          groups={groups}
          onPick={open}
          section={section}
        />
      </nav>
    </aside>
  );
}

/** Section title on desktop; on the phone, the button that opens the menu. */
function SectionHeader({
  current,
  group,
  menuOpen,
  onMenu,
  groups,
  section,
  onPick,
  badges,
}: MenuProps & {
  current: Entry | undefined;
  group: string | undefined;
  menuOpen: boolean;
  onMenu: (v: boolean) => void;
}) {
  const setMenuOpen = onMenu;
  const open = onPick;
  const currentGroup = group ? { title: group } : undefined;
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-background/95 px-3 backdrop-blur sm:px-4">
      <Sheet onOpenChange={setMenuOpen} open={menuOpen}>
        <SheetTrigger
          render={
            <button
              className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border bg-card px-3 py-2 text-left md:hidden"
              type="button"
            />
          }
        >
          {current ? (
            <Icon className="size-4 shrink-0" name={current.icon} />
          ) : null}
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-sm">
              {current?.label}
            </span>
            <span className="block truncate text-muted-foreground text-xs">
              {currentGroup?.title}
            </span>
          </span>
          <Icon
            className="size-4 shrink-0 text-muted-foreground"
            name="IconChevronDownSmall"
          />
        </SheetTrigger>
        <SheetContent className="max-h-[85vh] rounded-t-2xl p-0" side="bottom">
          <SheetHeader className="border-b px-4 py-3">
            <SheetTitle>Gestão</SheetTitle>
          </SheetHeader>
          <nav className="space-y-5 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <MenuGroups
              badges={badges}
              big
              groups={groups}
              onPick={open}
              section={section}
            />
          </nav>
        </SheetContent>
      </Sheet>
      <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex">
        {current ? (
          <span className="flex size-9 items-center justify-center rounded-xl bg-muted">
            <Icon className="size-4" name={current.icon} />
          </span>
        ) : null}
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs">{currentGroup?.title}</p>
          <h1 className="truncate font-semibold text-base leading-tight">
            {current?.label}
          </h1>
        </div>
      </div>
    </header>
  );
}

/** The screen of one section; stock screens wait for the bar's overview. */
function SectionBody({
  section,
  data,
  onOpen,
}: {
  section: ManageSection;
  data: InvOverview | null | undefined;
  onOpen: (s: ManageSection) => void;
}) {
  if (section === "products") {
    return <ProductsView />;
  }
  if (section === "cocktails") {
    return <CocktailsSection />;
  }
  if (section === "equipment") {
    return <EquipmentSection />;
  }
  if (section === "flyers") {
    return <FlyersSection />;
  }
  if (section === "ai") {
    return <FlyerAiSettingsView />;
  }
  return (
    <StockSection data={data}>
      {(d) => stockScreen(section, d, onOpen)}
    </StockSection>
  );
}

function stockScreen(
  section: ManageSection,
  d: InvOverview,
  onOpen: (s: ManageSection) => void
) {
  const screens: Partial<Record<ManageSection, () => ReactNode>> = {
    panel: () => <PanelSection onOpen={onOpen} />,
    items: () => <ItemsSection data={d} />,
    recipes: () => <RecipesSection data={d} />,
    suppliers: () => <SuppliersSection />,
    purchasing: () => <PurchasingSection data={d} />,
    invoices: () => <InvoicesSection data={d} />,
    count: () => <CountSection data={d} />,
    moves: () => <MovesSection data={d} />,
    sales: () => <SalesSection data={d} />,
    variance: () => <VarianceSection />,
    rollout: () => <RolloutSection />,
    setup: () => <SetupSection data={d} />,
  };
  return screens[section]?.() ?? null;
}

interface Badge {
  count: number;
  tone: "bad" | "warn" | "info";
}

/** What still needs someone, shown next to the screen that fixes it. */
function badgeCounts(
  p: PendingData | null | undefined
): Partial<Record<ManageSection, Badge>> {
  if (!p) {
    return {};
  }
  const urgent =
    p.free.count + p.invoices.count + p.low.count + p.noSheet.count;
  return {
    panel: { count: urgent, tone: p.free.count ? "bad" : "warn" },
    products: { count: p.free.count, tone: "bad" },
    invoices: { count: p.invoices.count, tone: "warn" },
    purchasing: { count: p.low.count, tone: "warn" },
    recipes: { count: p.noSheet.count, tone: "warn" },
  };
}

const BADGE_TONE = {
  bad: "bg-red-500 text-white",
  warn: "bg-amber-500 text-white",
  info: "bg-muted-foreground/20 text-foreground",
} as const;

function MenuGroups({
  groups,
  section,
  onPick,
  badges,
  collapsed = false,
  big = false,
}: {
  groups: { title: string; entries: Entry[] }[];
  section: ManageSection;
  onPick: (id: ManageSection) => void;
  badges: Partial<Record<ManageSection, Badge>>;
  collapsed?: boolean;
  big?: boolean;
}) {
  return (
    <>
      {groups.map((g) => (
        <div className="space-y-0.5" key={g.title}>
          {collapsed ? (
            <div className="mx-auto mb-1 h-px w-6 bg-border first:hidden" />
          ) : (
            <p className="px-2 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
              {g.title}
            </p>
          )}
          {g.entries.map((e) => (
            <MenuItem
              active={section === e.id}
              badge={badges[e.id]}
              big={big}
              collapsed={collapsed}
              entry={e}
              key={e.id}
              onPick={onPick}
            />
          ))}
        </div>
      ))}
    </>
  );
}

function MenuItem({
  entry: e,
  active,
  badge,
  big,
  collapsed,
  onPick,
}: {
  entry: Entry;
  active: boolean;
  badge: Badge | undefined;
  big: boolean;
  collapsed: boolean;
  onPick: (id: ManageSection) => void;
}) {
  const show = badge !== undefined && badge.count > 0;
  return (
    <button
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex w-full items-center gap-2.5 rounded-xl text-left transition-colors",
        big ? "px-3 py-3 text-base" : "px-2.5 py-2 text-sm",
        collapsed && "justify-center px-0",
        active
          ? "bg-foreground font-medium text-background shadow-sm"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
      onClick={() => onPick(e.id)}
      title={collapsed ? e.label : undefined}
      type="button"
    >
      <Icon
        className={cn("shrink-0", big ? "size-5" : "size-4")}
        name={e.icon}
      />
      {collapsed ? null : (
        <span className="min-w-0 flex-1 truncate">{e.label}</span>
      )}
      {show && !collapsed ? (
        <span
          className={cn(
            "min-w-5 rounded-full px-1.5 py-0.5 text-center font-semibold text-[10px] tabular-nums leading-none",
            BADGE_TONE[badge.tone]
          )}
        >
          {badge.count > 99 ? "99+" : badge.count}
        </span>
      ) : null}
      {show && collapsed ? (
        <span
          className={cn(
            "absolute top-1.5 right-2 size-2 rounded-full",
            BADGE_TONE[badge.tone]
          )}
        />
      ) : null}
    </button>
  );
}

const COLLAPSED_KEY = "cb:pos-manage:collapsed";

/** Side menu collapsed or not, remembered on this device. */
function useCollapsed() {
  const [collapsed, set] = useState(false);
  useEffect(() => {
    set(localStorage.getItem(COLLAPSED_KEY) === "1");
  }, []);
  const update = (next: boolean) => {
    set(next);
    localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
  };
  return [collapsed, update] as const;
}

function StockSection({
  data,
  children,
}: {
  data: InvOverview | null | undefined;
  children: (d: InvOverview) => ReactNode;
}) {
  let body: ReactNode;
  if (data === undefined) {
    body = (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  } else if (data === null) {
    body = (
      <p className={cn(CARD, "text-sm")}>Sem acesso ao estoque deste bar.</p>
    );
  } else {
    body = children(data);
  }
  return <div className="w-full space-y-3 p-3 sm:p-4 lg:p-6">{body}</div>;
}
