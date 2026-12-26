import type { IconName } from "@/lib/icons";

export interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: IconName;
}

export const navItems: NavItem[] = [
  {
    href: "/",
    label: "Início",
    description: "Sua tela inicial com widgets e papel de parede",
    icon: "IconHome",
  },
  {
    href: "/dashboard",
    label: "Dashboard",
    description: "Visão geral do restaurante",
    icon: "IconLayoutDashboard",
  },
  {
    href: "/staff",
    label: "Staff report",
    description: "Desempenho de cada funcionário na Lightspeed, por dia",
    icon: "IconUserGroup",
  },
  {
    href: "/tableo",
    label: "Reservas Tableo",
    description: "Reservas de cada bar lidas do Tableo (somente leitura)",
    icon: "IconCalendar1",
  },
  {
    href: "/ia",
    label: "Assistente IA",
    description: "Converse com o Claude sobre o seu restaurante",
    icon: "IconSparklesSoft",
  },
  {
    href: "/agentes",
    label: "Agentes",
    description: "Crie, salve e edite agentes automáticos (Claude Agent SDK)",
    icon: "IconAgents",
  },
  {
    href: "/code",
    label: "Code",
    description: "Sessões do Claude na nuvem nos seus repositórios do GitHub",
    icon: "IconCodeAssistant",
  },
  {
    href: "/voz",
    label: "Voz",
    description: "Escuta contínua, conversa por voz e anotações",
    icon: "IconMicrophone",
  },
  {
    href: "/email",
    label: "E-mail",
    description: "Caixa de entrada do Gmail",
    icon: "IconEmail1",
  },
  {
    href: "/whatsapp",
    label: "WhatsApp",
    description: "Suas conversas do WhatsApp",
    icon: "IconWhatsapp",
  },
  {
    href: "/telegram",
    label: "Telegram",
    description: "Conversas, busca e todas as ferramentas do Telegram",
    icon: "IconTelegram",
  },
  {
    href: "/metatrader",
    label: "MetaTrader",
    description: "Conta MT5: ordens, posições, mercado e histórico",
    icon: "IconChart1",
  },
  {
    href: "/videos",
    label: "Meus vídeos",
    description: "Biblioteca: salvos, playlists e player",
    icon: "IconPlayCircle",
  },
  {
    href: "/youtube",
    label: "YouTube",
    description: "Pesquisa, playlists e transcrição de vídeos",
    icon: "IconYoutube",
  },
  {
    href: "/conectores",
    label: "Conectores",
    description:
      "Notion, GitHub, Gmail, Drive, YouTube, WhatsApp, Telegram e MetaTrader",
    icon: "IconConnectors1",
  },
  {
    href: "/navegador",
    label: "Navegador",
    description: "Seus sites, favoritos e histórico",
    icon: "IconGlobe",
  },
  {
    href: "/noticias",
    label: "Notícias financeiras",
    description:
      "Mercados, economia e empresas: MarketWatch, Bloomberg, Investing.com…",
    icon: "IconNewspaper",
  },
  {
    href: "/graficos",
    label: "Gráficos",
    description:
      "Forex, ouro, índices, ações e cripto em tempo real, com desenhos e replay",
    icon: "IconTradingViewCandles",
  },
  {
    href: "/cot",
    label: "COT (CFTC)",
    description:
      "Posicionamento semanal de fundos e hedgers: moedas, ouro, índices, petróleo",
    icon: "IconUserGroup",
  },
  {
    href: "/ict",
    label: "The Inner Circle Trader",
    description:
      "ICT Monitor: posts de @I_Am_The_ICT no X, analisados pelo Grok",
    icon: "IconTarget",
  },
  {
    href: "/calendario",
    label: "Calendário econômico",
    description:
      "Indicadores e eventos que movem o mercado, com impacto e resultados",
    icon: "IconCalendarClock",
  },
  {
    href: "/escala",
    label: "Escala de trabalho",
    description: "Seus turnos: dia, horário e local de trabalho",
    icon: "IconCalendarClock",
  },
  {
    href: "/ferry",
    label: "Ferry",
    description: "Horários do ferry Sliema ↔ Bugibba, pelo mês em Malta",
    icon: "IconShip",
  },
  {
    href: "/notas",
    label: "Notas",
    description: "Notas em Markdown, gráficos, mídias e grafo de conexões",
    icon: "IconNotebook",
  },
  {
    href: "/pos",
    label: "POS",
    description: "Caixa, mesas, pedidos e pagamentos",
    icon: "IconStore1",
  },
  {
    href: "/financas",
    label: "Finanças",
    description: "Receitas, despesas e fluxo de caixa",
    icon: "IconCoins",
  },
  {
    href: "/financas-pessoais",
    label: "Finanças Pessoais",
    description: "Extratos do banco viram dashboard automaticamente",
    icon: "IconWallet2",
  },
  {
    href: "/rh",
    label: "Recursos Humanos",
    description: "Equipe, desempenho e escalas",
    icon: "IconPeople",
  },
  {
    href: "/reservas",
    label: "Reservas",
    description: "Reservas de todos os bares e canais, mesas e walk-ins",
    icon: "IconCalendarCheck",
  },
  {
    href: "/operacoes",
    label: "Operations",
    description:
      "Departamentos, checklists de limpeza e fechamento, documentos",
    icon: "IconChecklist",
  },
  {
    href: "/cardapio",
    label: "Cardápio",
    description: "Pratos, vendas e margens",
    icon: "IconForkKnife",
  },
  {
    href: "/bebidas",
    label: "Bebidas",
    description: "Vinhos, destilados, cervejas e coquetéis",
    icon: "IconDrink",
  },
  {
    href: "/documentos",
    label: "Documentos",
    description: "Pastas, fotos, vídeos, PDFs, digitalizar e notas fiscais",
    icon: "IconFolder1",
  },
  {
    href: "/configuracoes",
    label: "Configurações",
    description: "Perfil, tema e tipografia",
    icon: "IconSettingsGear1",
  },
];

const TRAILING_SLASHES = /\/+$/;

export function normalizePath(pathname: string | null) {
  if (!pathname || pathname === "/") {
    return "/";
  }
  return pathname.replace(TRAILING_SLASHES, "");
}

/** The nav item for a path, including its sub-pages (/escala/importar). */
export function navItemFor(pathname: string) {
  return (
    navItems.find((i) => i.href === pathname) ??
    navItems.find((i) => i.href !== "/" && pathname.startsWith(`${i.href}/`))
  );
}

/* --------------------------------- groups -------------------------------- */

/** Company work (bars, staff, money) or the owner's own tools. */
export type NavSpace = "empresa" | "pessoal";

export interface NavGroup {
  id: string;
  label: string;
  space: NavSpace;
  /** Page hrefs in display order. */
  items: string[];
}

export const NAV_SPACES: { id: NavSpace; label: string }[] = [
  { id: "empresa", label: "Empresa" },
  { id: "pessoal", label: "Pessoal" },
];

/**
 * How the menu is organised. Routes do not change; a new page only needs
 * a line here (pages not listed show under "Outros").
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "overview",
    label: "Visão geral",
    space: "empresa",
    items: ["/", "/dashboard"],
  },
  {
    id: "menu",
    label: "Cardápio e produtos",
    space: "empresa",
    items: ["/cardapio", "/bebidas"],
  },
  {
    id: "ops",
    label: "Operações",
    space: "empresa",
    items: ["/documentos"],
  },
  { id: "finance", label: "Finanças", space: "empresa", items: ["/financas"] },
  {
    id: "ai",
    label: "IA",
    space: "empresa",
    items: ["/ia", "/agentes", "/voz"],
  },
  {
    id: "admin",
    label: "Administração",
    space: "empresa",
    items: ["/conectores", "/configuracoes"],
  },
  {
    id: "comms",
    label: "Comunicação",
    space: "pessoal",
    items: ["/email", "/whatsapp", "/telegram"],
  },
  {
    id: "trading",
    label: "Trading",
    space: "pessoal",
    items: [
      "/metatrader",
      "/graficos",
      "/noticias",
      "/calendario",
      "/cot",
      "/ict",
    ],
  },
  {
    id: "personal",
    label: "Notas e rotina",
    space: "pessoal",
    items: ["/notas", "/financas-pessoais", "/escala", "/ferry"],
  },
  {
    id: "media",
    label: "Mídia e ferramentas",
    space: "pessoal",
    items: ["/videos", "/youtube", "/navegador", "/code"],
  },
];

export interface NavSection extends Omit<NavGroup, "items"> {
  items: NavItem[];
}

/**
 * Pages reached from the buttons at the top of the Dashboard (per bar), not
 * from the menu.
 */
export const NAV_INSIDE: string[] = [
  "/pos",
  "/rh",
  "/staff",
  "/operacoes",
  "/reservas",
  "/tableo",
];

/** The menu as groups of pages (unlisted pages go to "Outros"). */
export function navSections(): NavSection[] {
  const byHref = new Map(navItems.map((i) => [i.href, i]));
  const inside = new Set(NAV_INSIDE);
  const listed = new Set([...NAV_GROUPS.flatMap((g) => g.items), ...NAV_INSIDE]);
  const sections: NavSection[] = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.flatMap((h) => (inside.has(h) ? [] : (byHref.get(h) ?? []))),
  })).filter((g) => g.items.length > 0);
  const rest = navItems.filter((i) => !listed.has(i.href));
  if (rest.length > 0) {
    sections.push({
      id: "other",
      label: "Outros",
      space: "empresa",
      items: rest,
    });
  }
  return sections;
}

/** The group a page belongs to. */
export function navGroupOf(href: string) {
  return NAV_GROUPS.find((g) => g.items.includes(href));
}
