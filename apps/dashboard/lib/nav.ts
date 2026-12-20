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
