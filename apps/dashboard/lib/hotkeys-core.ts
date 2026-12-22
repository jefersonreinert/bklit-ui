/**
 * Keyboard shortcuts: the parts shared by the app and the server (no React).
 *
 * Shortcuts live in scopes. A scope is active only on its page (Dashboard,
 * Gráficos…), so the same keys can mean different things in different
 * scopes without clashing. Inside one scope a combination is used once, and
 * never one the app or the browser keeps for itself.
 *
 * A combination is written "Ctrl+Shift+K": modifiers in the order Ctrl,
 * Alt, Shift (Cmd on a Mac counts as Ctrl), then one key.
 */

export type Combo = string;

export interface HotkeyScope {
  id: string;
  label: string;
  /** Where it is active. */
  where: string;
  /** Page the scope belongs to. */
  path: string;
}

export const HOTKEY_SCOPES: HotkeyScope[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    where: "Na aba Dashboard: abrem os atalhos de cada bar",
    path: "/dashboard",
  },
  {
    id: "charts",
    label: "Gráficos",
    where: "Na aba Gráficos",
    path: "/graficos",
  },
];

/** A built-in command of a scope (its keys can be changed in Configurações). */
export interface HotkeyAction {
  id: string;
  scope: string;
  group: string;
  label: string;
  defaults: Combo[];
}

export const HOTKEY_ACTIONS: HotkeyAction[] = [
  {
    id: "charts.search",
    scope: "charts",
    group: "Gráfico",
    label: "Buscar símbolo",
    defaults: ["Alt+K"],
  },
  {
    id: "charts.indicators",
    scope: "charts",
    group: "Gráfico",
    label: "Abrir indicadores",
    defaults: ["/"],
  },
  {
    id: "charts.layouts",
    scope: "charts",
    group: "Gráfico",
    label: "Abrir layouts do gráfico",
    defaults: ["."],
  },
  {
    id: "charts.saveLayout",
    scope: "charts",
    group: "Gráfico",
    label: "Salvar layout do gráfico",
    defaults: ["Ctrl+S"],
  },
  {
    id: "charts.newLayout",
    scope: "charts",
    group: "Gráfico",
    label: "Novo layout",
    defaults: [],
  },
  {
    id: "charts.settings",
    scope: "charts",
    group: "Gráfico",
    label: "Configurações do gráfico",
    defaults: ["Alt+,"],
  },
  {
    id: "charts.goTo",
    scope: "charts",
    group: "Gráfico",
    label: "Ir para a data",
    defaults: ["Alt+G"],
  },
  {
    id: "charts.resetView",
    scope: "charts",
    group: "Gráfico",
    label: "Restaurar a visão do gráfico",
    defaults: ["Alt+R"],
  },
  {
    id: "charts.snapshotDownload",
    scope: "charts",
    group: "Gráfico",
    label: "Baixar imagem do gráfico",
    defaults: ["Ctrl+Alt+S"],
  },
  {
    id: "charts.snapshotCopy",
    scope: "charts",
    group: "Gráfico",
    label: "Copiar imagem do gráfico",
    defaults: ["Ctrl+Shift+S"],
  },
  {
    id: "charts.fullscreen",
    scope: "charts",
    group: "Gráfico",
    label: "Tela cheia",
    defaults: ["Shift+F"],
  },
  {
    id: "charts.overview",
    scope: "charts",
    group: "Gráfico",
    label: "Visão geral do símbolo",
    defaults: ["Alt+O"],
  },
  {
    id: "charts.pine",
    scope: "charts",
    group: "Gráfico",
    label: "Abrir o editor Pine",
    defaults: ["Alt+E"],
  },
  {
    id: "charts.hotkeys",
    scope: "charts",
    group: "Gráfico",
    label: "Mostrar atalhos de teclado",
    defaults: ["Shift+/"],
  },
  {
    id: "charts.left",
    scope: "charts",
    group: "Navegação",
    label: "Mover 1 barra para a esquerda (ou o desenho selecionado)",
    defaults: ["ArrowLeft"],
  },
  {
    id: "charts.right",
    scope: "charts",
    group: "Navegação",
    label: "Mover 1 barra para a direita (ou o desenho selecionado)",
    defaults: ["ArrowRight"],
  },
  {
    id: "charts.farLeft",
    scope: "charts",
    group: "Navegação",
    label: "Mover bem para a esquerda",
    defaults: ["Ctrl+ArrowLeft"],
  },
  {
    id: "charts.farRight",
    scope: "charts",
    group: "Navegação",
    label: "Mover bem para a direita",
    defaults: ["Ctrl+ArrowRight"],
  },
  {
    id: "charts.first",
    scope: "charts",
    group: "Navegação",
    label: "Ir para a primeira barra",
    defaults: ["Alt+Shift+ArrowLeft"],
  },
  {
    id: "charts.last",
    scope: "charts",
    group: "Navegação",
    label: "Ir para a última barra",
    defaults: ["Alt+Shift+ArrowRight"],
  },
  {
    id: "charts.zoomIn",
    scope: "charts",
    group: "Navegação",
    label: "Aproximar (zoom +)",
    defaults: ["Ctrl+ArrowUp"],
  },
  {
    id: "charts.zoomOut",
    scope: "charts",
    group: "Navegação",
    label: "Afastar (zoom −)",
    defaults: ["Ctrl+ArrowDown"],
  },
  {
    id: "charts.nextSymbol",
    scope: "charts",
    group: "Navegação",
    label: "Próximo símbolo da lista",
    defaults: ["Space"],
  },
  {
    id: "charts.prevSymbol",
    scope: "charts",
    group: "Navegação",
    label: "Símbolo anterior da lista",
    defaults: ["Shift+Space"],
  },
  {
    id: "charts.replay",
    scope: "charts",
    group: "Replay",
    label: "Ligar ou desligar o replay",
    defaults: ["Alt+Shift+P"],
  },
  {
    id: "charts.replayPlay",
    scope: "charts",
    group: "Replay",
    label: "Play ou pausa do replay",
    defaults: ["Shift+ArrowDown"],
  },
  {
    id: "charts.replayForward",
    scope: "charts",
    group: "Replay",
    label: "Avançar 1 barra no replay",
    defaults: ["Shift+ArrowRight"],
  },
  {
    id: "charts.replayBack",
    scope: "charts",
    group: "Replay",
    label: "Voltar 1 barra no replay",
    defaults: ["Shift+ArrowLeft"],
  },
  {
    id: "charts.undo",
    scope: "charts",
    group: "Desenhos",
    label: "Desfazer",
    defaults: ["Ctrl+Z"],
  },
  {
    id: "charts.redo",
    scope: "charts",
    group: "Desenhos",
    label: "Refazer",
    defaults: ["Ctrl+Y", "Ctrl+Shift+Z"],
  },
  {
    id: "charts.deleteDrawing",
    scope: "charts",
    group: "Desenhos",
    label: "Apagar o desenho selecionado",
    defaults: ["Delete", "Backspace"],
  },
  {
    id: "charts.cancelTool",
    scope: "charts",
    group: "Desenhos",
    label: "Cancelar ferramenta ou seleção",
    defaults: ["Escape"],
  },
  {
    id: "charts.copyDrawing",
    scope: "charts",
    group: "Desenhos",
    label: "Copiar o desenho selecionado",
    defaults: ["Ctrl+C"],
  },
  {
    id: "charts.pasteDrawing",
    scope: "charts",
    group: "Desenhos",
    label: "Colar desenho",
    defaults: ["Ctrl+V"],
  },
  {
    id: "charts.cloneDrawing",
    scope: "charts",
    group: "Desenhos",
    label: "Duplicar o desenho selecionado",
    defaults: ["Ctrl+D"],
  },
  {
    id: "charts.moveUp",
    scope: "charts",
    group: "Desenhos",
    label: "Mover o desenho selecionado para cima",
    defaults: ["ArrowUp"],
  },
  {
    id: "charts.moveDown",
    scope: "charts",
    group: "Desenhos",
    label: "Mover o desenho selecionado para baixo",
    defaults: ["ArrowDown"],
  },
  {
    id: "charts.hideDrawings",
    scope: "charts",
    group: "Desenhos",
    label: "Esconder ou mostrar todos os desenhos",
    defaults: ["Ctrl+Alt+H"],
  },
  {
    id: "charts.lockDrawings",
    scope: "charts",
    group: "Desenhos",
    label: "Travar ou destravar todos os desenhos",
    defaults: [],
  },
  {
    id: "charts.clearDrawings",
    scope: "charts",
    group: "Desenhos",
    label: "Apagar todos os desenhos",
    defaults: [],
  },
  {
    id: "charts.drawSettings",
    scope: "charts",
    group: "Desenhos",
    label: "Estilo do desenho selecionado",
    defaults: ["Alt+Enter"],
  },
  {
    id: "charts.toolRail",
    scope: "charts",
    group: "Desenhos",
    label: "Mostrar ou esconder a barra de ferramentas",
    defaults: ["Alt+D"],
  },
  {
    id: "charts.tool.trendline",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Linha de tendência",
    defaults: ["Alt+T"],
  },
  {
    id: "charts.tool.ray",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Raio",
    defaults: [],
  },
  {
    id: "charts.tool.extendedline",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Linha estendida",
    defaults: [],
  },
  {
    id: "charts.tool.hline",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Linha horizontal",
    defaults: ["Alt+H"],
  },
  {
    id: "charts.tool.hray",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Raio horizontal",
    defaults: ["Alt+J"],
  },
  {
    id: "charts.tool.vline",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Linha vertical",
    defaults: ["Alt+V"],
  },
  {
    id: "charts.tool.crossline",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Cruz",
    defaults: ["Alt+C"],
  },
  {
    id: "charts.tool.arrow",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Seta",
    defaults: [],
  },
  {
    id: "charts.tool.parallel_channel",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Canal paralelo",
    defaults: [],
  },
  {
    id: "charts.tool.rectangle",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Retângulo",
    defaults: ["Alt+Shift+R"],
  },
  {
    id: "charts.tool.fibonacci",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Fibonacci",
    defaults: ["Alt+F"],
  },
  {
    id: "charts.tool.measure",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Medir",
    defaults: ["Alt+M"],
  },
  {
    id: "charts.tool.text",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Texto",
    defaults: ["Alt+X"],
  },
  {
    id: "charts.tool.price_label",
    scope: "charts",
    group: "Ferramentas de desenho",
    label: "Etiqueta de preço",
    defaults: [],
  },
  {
    id: "charts.trade",
    scope: "charts",
    group: "Negociação",
    label: "Abrir ou fechar a boleta",
    defaults: ["Shift+T"],
  },
  {
    id: "charts.buy",
    scope: "charts",
    group: "Negociação",
    label: "Boleta de compra (não envia sozinha)",
    defaults: ["Shift+B"],
  },
  {
    id: "charts.sell",
    scope: "charts",
    group: "Negociação",
    label: "Boleta de venda (não envia sozinha)",
    defaults: ["Shift+S"],
  },
  {
    id: "charts.buyLimit",
    scope: "charts",
    group: "Negociação",
    label: "Boleta de compra limitada",
    defaults: ["Alt+Shift+B"],
  },
  {
    id: "charts.sellLimit",
    scope: "charts",
    group: "Negociação",
    label: "Boleta de venda limitada",
    defaults: ["Alt+Shift+S"],
  },
  {
    id: "charts.journal",
    scope: "charts",
    group: "Negociação",
    label: "Abrir o diário",
    defaults: ["Alt+Shift+J"],
  },
  {
    id: "charts.createAlert",
    scope: "charts",
    group: "Alertas e lista",
    label: "Criar alerta no preço atual",
    defaults: ["Alt+A"],
  },
  {
    id: "charts.alerts",
    scope: "charts",
    group: "Alertas e lista",
    label: "Abrir alertas",
    defaults: ["Alt+Shift+A"],
  },
  {
    id: "charts.watchlist",
    scope: "charts",
    group: "Alertas e lista",
    label: "Abrir a lista de símbolos",
    defaults: ["Alt+W"],
  },
];

export const actionById = (id: string) =>
  HOTKEY_ACTIONS.find((a) => a.id === id);

/** Mouse and typing gestures of a scope: shown in the list, not editable. */
export const HOTKEY_GESTURES: {
  scope: string;
  group: string;
  label: string;
  keys: string;
}[] = [
  {
    scope: "charts",
    group: "Gráfico",
    label: "Trocar o intervalo",
    keys: "Números (+ m, h, d, s) e Enter",
  },
  {
    scope: "charts",
    group: "Navegação",
    label: "Zoom no cursor",
    keys: "Rolar o mouse",
  },
  {
    scope: "charts",
    group: "Navegação",
    label: "Mover o gráfico",
    keys: "Arrastar · deslizar para o lado",
  },
  {
    scope: "charts",
    group: "Desenhos",
    label: "Ferramentas favoritas",
    keys: "Alt+1 … Alt+9",
  },
  {
    scope: "charts",
    group: "Desenhos",
    label: "Menu do gráfico ou do desenho",
    keys: "Clique direito",
  },
];

/** What a shortcut you create can do (per scope). */
export const CUSTOM_KINDS: Record<
  string,
  { id: string; label: string; hint: string }[]
> = {
  charts: [
    {
      id: "symbol",
      label: "Abrir um símbolo",
      hint: "Ex.: EURUSD, BTCUSD, PETR4.SA",
    },
    {
      id: "interval",
      label: "Trocar o intervalo",
      hint: "Ex.: 1m, 15m, 1h, 4h, D",
    },
    {
      id: "tool",
      label: "Escolher uma ferramenta",
      hint: "Ferramenta de desenho",
    },
  ],
};

export const customActionId = (id: string) => `custom:${id}`;

/**
 * Taken in every scope: the desktop app's own shortcuts and keys the
 * browser never lets a page use.
 */
export const RESERVED: Record<Combo, string> = {
  "Ctrl+T": "Nova aba (app desktop e navegador)",
  "Ctrl+Shift+T": "Reabrir aba fechada",
  "Ctrl+W": "Fechar aba",
  "Ctrl+Shift+W": "Fechar aba",
  "Ctrl+N": "Nova janela do navegador",
  "Ctrl+Shift+N": "Janela anônima do navegador",
  "Ctrl+Tab": "Próxima aba",
  "Ctrl+Shift+Tab": "Aba anterior",
  "Ctrl+K": "Busca do app desktop",
  "Ctrl+R": "Recarregar",
  F5: "Recarregar",
  F12: "Ferramentas do desenvolvedor",
  "Ctrl+Shift+A": "Assistente do app desktop",
  "Ctrl+`": "Terminal do app desktop",
  "Ctrl+=": "Zoom",
  "Ctrl+-": "Zoom",
  "Ctrl+0": "Zoom",
  "Ctrl+1": "Ir para a aba 1",
  "Ctrl+2": "Ir para a aba 2",
  "Ctrl+3": "Ir para a aba 3",
  "Ctrl+4": "Ir para a aba 4",
  "Ctrl+5": "Ir para a aba 5",
  "Ctrl+6": "Ir para a aba 6",
  "Ctrl+7": "Ir para a aba 7",
  "Ctrl+8": "Ir para a aba 8",
  "Ctrl+9": "Ir para a última aba",
  Escape: "Fechar janelas e painéis",
};

/** Work, but the web browser shows its own thing first (desktop app is fine). */
export const BROWSER_WARN: Record<Combo, string> = {
  "Ctrl+L": "o navegador vai para a barra de endereço",
  "Ctrl+D": "o navegador abre os favoritos",
  "Ctrl+H": "o navegador abre o histórico",
  "Ctrl+J": "o navegador abre os downloads",
  "Ctrl+P": "o navegador abre a impressão",
  "Ctrl+F": "o navegador abre a busca na página",
};

const MODS = ["Ctrl", "Alt", "Shift"] as const;
const KEY =
  /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Enter|Space|Tab|Escape|Delete|Backspace|Insert|Home|End|PageUp|PageDown|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|[`\-=[\]\\;',./])$/;

/** Whether text is a well-formed combination ("Ctrl+Shift+K"). */
export function validCombo(combo: string) {
  if (combo.length > 40) {
    return false;
  }
  const parts = combo.split("+");
  // "Ctrl+=" splits fine; a lone "+" key is written "=" (same key)
  const key = parts.pop() ?? "";
  if (!KEY.test(key)) {
    return false;
  }
  let last = -1;
  for (const p of parts) {
    const i = MODS.indexOf(p as (typeof MODS)[number]);
    if (i <= last) {
      return false;
    }
    last = i;
  }
  return true;
}

/** Why a combination cannot be used (any scope), or null. */
export function reservedReason(combo: Combo) {
  return RESERVED[combo] ?? null;
}
