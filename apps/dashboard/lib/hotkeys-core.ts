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
    id: "charts.saveLayout",
    scope: "charts",
    group: "Layout",
    label: "Salvar layout do gráfico",
    defaults: ["Ctrl+S"],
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
];

export const actionById = (id: string) =>
  HOTKEY_ACTIONS.find((a) => a.id === id);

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
