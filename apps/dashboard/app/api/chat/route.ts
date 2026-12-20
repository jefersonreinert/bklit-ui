import Anthropic from "@anthropic-ai/sdk";
import type { NextRequest } from "next/server";
import { SYSTEM_PROMPT } from "@/lib/ai-context";
import type { ChatStreamEvent } from "@/lib/ai-events";
import {
  AI_MODELS,
  type AiModelId,
  DEFAULT_GROQ_MODEL,
  DEFAULT_MODEL,
  isGroqModel,
} from "@/lib/ai-models";
import {
  GITHUB_MCP_URL,
  readGithubConnection,
} from "@/lib/server/github-connector";
import {
  googleCookieHeader,
  googleSession,
  sealGoogleConnection,
} from "@/lib/server/google-connector";
import {
  googleInstructions,
  googleTools,
  isGoogleTool,
  runGoogleTool,
  toolServer,
} from "@/lib/server/google-tools";
import { groqKey, runGroqConversation } from "@/lib/server/groq-chat";
import {
  isMetatraderTool,
  METATRADER_INSTRUCTIONS,
  METATRADER_TOOLS,
  runMetatraderTool,
} from "@/lib/server/metatrader-tools";
import {
  CONNECTION_COOKIE,
  cookieOptions,
  ensureFreshToken,
  NOTION_MCP_URL,
  sealConnection,
} from "@/lib/server/notion-connector";
import {
  isPanelTool,
  PANEL_INSTRUCTIONS,
  PANEL_TOOLS,
  panelToolsAvailable,
  runPanelTool,
} from "@/lib/server/panel-tools";
import { connectorsSecret } from "@/lib/server/sealed-cookie";
import {
  isTelegramTool,
  runTelegramTool,
  TELEGRAM_INSTRUCTIONS,
  TELEGRAM_TOOLS,
} from "@/lib/server/telegram-tools";
import { hasAccess, whatsappConfig } from "@/lib/server/whatsapp";
import {
  isWhatsappTool,
  runWhatsappTool,
  WHATSAPP_INSTRUCTIONS,
  WHATSAPP_TOOLS,
} from "@/lib/server/whatsapp-tools";
import {
  isYoutubeTool,
  runYoutubeTool,
  YOUTUBE_INSTRUCTIONS,
  youtubeAvailable,
  youtubeTools,
} from "@/lib/server/youtube-tools";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Long answers (and tool calls) can take a while; allow up to 5 minutes.
export const maxDuration = 300;

const MAX_MESSAGES = 40;
const MAX_CHARS = 12_000;
/** Tool loops (pause_turn or client tools) before giving up. */
const MAX_TURNS = 10;

const GITHUB_INSTRUCTIONS = (login: string) =>
  `A conta do GitHub @${login} está conectada (servidor MCP oficial "github"). Use as ferramentas do GitHub para repositórios, código, issues, pull requests, commits, branches, releases e GitHub Actions: busque e leia antes de responder e cite o repositório e o número da issue/PR. Antes de qualquer ação que altere algo (criar ou editar arquivos, abrir/fechar/mesclar PRs, criar issues, comentar, criar branches), diga exatamente o que será feito e peça confirmação, a menos que a usuária já tenha pedido explicitamente essa ação. Nunca apague repositórios nem force alterações em branches protegidas.`;

const NOTION_INSTRUCTIONS = `O workspace do Notion da gerente está conectado (servidor MCP "notion"). Use as ferramentas do Notion quando a pergunta envolver documentos, fichas, procedimentos, atas, escalas ou qualquer conteúdo que possa estar lá: busque antes de responder e cite o título das páginas usadas. Antes de criar ou alterar páginas, confirme com a usuária o que será escrito, a menos que ela tenha pedido explicitamente.`;

interface ChatRequest {
  model?: string;
  messages?: {
    role: "user" | "assistant";
    content: string;
    /** Photos (base64) sent with a user message. */
    images?: { media_type?: string; data?: string }[];
  }[];
  connectors?: string[];
  user?: { name?: string; role?: string };
  /** "voice" = the reply will be spoken aloud (Voz page). */
  style?: ChatStyle;
}

type ChatStyle = "voice" | "notes" | "write" | "block" | "edit";

const STYLE_INSTRUCTIONS: Record<ChatStyle, string> = {
  edit: `Você é a IA de uma página do app de notas (estilo Notion) e EXECUTA pedidos sobre a página: mudar ícone, capa, título, criar subpáginas, mexer em bancos de dados (colunas, linhas, relações, fórmulas, visualizações) e escrever texto. Você recebe o estado atual da página em JSON.
Responda SOMENTE com um objeto JSON válido (sem markdown, sem texto antes ou depois) no formato:
{"ops":[...], "message":"frase curta em português dizendo o que foi feito"}
Operações (campo "op"):
- {"op":"set_icon","icon":"🚀"} — um emoji; ou "logo:<nome da marca>" (ex.: "logo:GitHub"); ou "trading:<ticker>" (logo da empresa/corretora, ex.: "trading:AAPL", "trading:TSLA"); ou "none". Opcional "page":"<título de outra página>" para mudar outra página.
- {"op":"set_cover","cover":"grad:<0-7>"} — capas em degradê: 0 terracota/pêssego, 1 verde-musgo, 2 azul-noite/areia, 3 café/caramelo, 4 roxo/rosa, 5 petróleo/verde-água, 6 sol radial, 7 preto. Ou "text:<marca>" para um logo de TEXTO (wordmark) centralizado na capa (ex.: "text:OpenAI", "text:Anthropic", "text:Adobe"); ou "trading:<ticker>" (ex.: "trading:NVDA"); ou "logo:<marca>"; ou "library:<nome do arquivo>" de uma imagem da biblioteca listada no estado; ou "none". Opcional "page".
- {"op":"set_many","pages":"subpages"|"all"|"this_and_all"|["título", ...],"icon":"...","cover":"..."} — o MESMO ícone e/ou capa em várias páginas de uma vez ("subpages" = só as subpáginas diretas desta página; "all" = todas as páginas dentro dela, em qualquer nível; "this_and_all" = esta página e todas dentro dela). Aceita os mesmos valores de set_icon/set_cover; omita "icon" ou "cover" para não mudar. Para valores DIFERENTES por página (ex.: um emoji que combine com cada título), use um set_icon/set_cover por página com "page" — dá para mandar dezenas de operações de uma vez. "subpageCount" no estado diz quantas subpáginas existem; se forem mais do que as listadas, use set_many.
- {"op":"rename","title":"..."} (opcional "page")
- {"op":"pin","pinned":true|false} (opcional "page")
- {"op":"create_page","title":"...","icon":"📄","content":"markdown opcional"} — subpágina desta página.
- {"op":"write","mode":"append"|"replace","instruction":"o que escrever"} — use quando o pedido for escrever/resumir/organizar TEXTO da página; outra IA escreve ao vivo depois. Não escreva o texto aqui.
- {"op":"create_database","title":"título opcional acima da tabela","columns":[{"name":"Nome","type":"title"},{"name":"Preço","type":"number","format":"real"},{"name":"Status","type":"status","options":["A fazer","Feito"]}],"rows":[{"Nome":"Item 1","Preço":"10"}],"views":["table","board"]}
- {"op":"db_add_column","db":0,"name":"...","type":"<tipo>","options":["..."],"formula":"...","format":"number|real|dollar|euro|percent"}
- {"op":"db_update_column","db":0,"column":"<nome ou id>","name":"novo nome","type":"...","options":["..."],"formula":"...","format":"..."}
- {"op":"db_delete_column","db":0,"column":"..."}
- {"op":"db_add_rows","db":0,"rows":[{"<coluna>":"valor"}]}
- {"op":"db_update_rows","db":0,"rows":["<id ou título da linha>"] ou "all","set":{"<coluna>":"valor"}}
- {"op":"db_delete_rows","db":0,"rows":["<id ou título>"]}
- {"op":"db_add_view","db":0,"type":"table|board|timeline|calendar|list|gallery|chart|feed|map","name":"...","groupBy":"<coluna>","dateColumn":"<coluna>","endColumn":"<coluna>","sort":{"column":"<coluna>","dir":"asc|desc"},"filters":[{"column":"<coluna>","values":["..."]}],"hidden":["<coluna>"],"chart":{"kind":"bar|bar-horizontal|line|donut","x":"<coluna>","y":"<coluna numérica ou null>","agg":"count|sum|avg"}}
- {"op":"db_update_view","db":0,"view":"<nome ou id>", ...mesmos campos da db_add_view (e "name" para renomear)}
- {"op":"db_delete_view","db":0,"view":"<nome ou id>"}
Tipos de coluna: title, text, number, select, multi_select, status, relation, date, url, email, phone, checkbox, files, place, formula.
Valores: datas em ISO (2026-12-19 ou 2026-12-19T14:30); checkbox "Yes"/"No"; multi_select e relation com vários valores separados por ", "; relation usa os títulos das páginas relacionadas (de preferência títulos que existem no estado).
Fórmulas (tipo formula): prop("Coluna"), + - * / % ^, == != > < >= <=, and/or/not, if(cond, a, b), round(x, casas), floor, ceil, abs, min, max, sum, average, concat, join(sep, ...), lower, upper, length, contains, replace, slice, toNumber, empty, now(), today(), dateBetween(a, b, "days|weeks|months|years"), dateAdd(data, n, "days"), formatDate(d), year, month, day. Ex.: prop("Preço") * prop("Qtd"); if(prop("Pago"), "✅", "⏳"); dateBetween(prop("Prazo"), today(), "days").
"db" é o índice do banco na página (0 = o primeiro). Refira-se a colunas, linhas e visualizações pelo nome ou id do estado. Faça tudo o que foi pedido de uma vez, com quantas operações precisar. Se o pedido for só uma pergunta sobre a página, responda em "message" com "ops":[]. Se precisar de dados externos (e-mails, agenda, finanças), consulte as ferramentas antes e use dados reais nas operações.`,  voice:
    "Você está em uma conversa por voz: a resposta será lida em voz alta no fone. Responda em português falado e natural, em no máximo 3 a 4 frases curtas, sem markdown, sem tabelas, sem listas com símbolos e sem emojis. Diga números de forma falada (ex.: 'cerca de vinte e sete por cento'). Se a pessoa pedir detalhes, ofereça continuar.",
  notes:
    "Você está recebendo a transcrição automática de um microfone (pode ter erros de reconhecimento e frases cortadas). Corrija mentalmente os erros óbvios e responda exatamente o que for pedido.",
  write:
    "Você está escrevendo AO VIVO dentro de uma nota do editor de notas (Markdown, estilo Notion); a pessoa vê cada letra aparecendo. Responda SOMENTE com o texto que entra na nota: sem saudação, sem preâmbulo, sem comentar o que vai fazer e sem cercar tudo em bloco de código. Use títulos (##), listas, tabelas, citações e **negrito** quando ajudarem. Pode usar [[Título]] para ligar outras notas existentes e blocos ```chart (no formato descrito nas instruções de gráficos) quando um gráfico ajudar. Quando precisar de dados (e-mails, agenda, finanças, notas, GitHub, Notion), consulte as ferramentas e os dados do painel antes de escrever e use números reais. Se pedirem para continuar, continue de onde o texto parou, sem repetir.",
  block: `Você cria BLOCOS PERSONALIZADOS para o app de notas (como os custom blocks do Notion): um componente React que roda dentro da nota, num iframe isolado, com prévia ao vivo. SEMPRE em React + TypeScript (TSX), nunca HTML solto.
Responda EXATAMENTE neste formato, sem nenhum outro texto:
TITLE: <nome curto do bloco>
ACCESS: <notes, databases, ou vazio — só o que o código usa>
\`\`\`tsx
<o código completo>
\`\`\`
Ambiente:
- Um único arquivo. O export default é um componente SEM props obrigatórias: é ele que aparece na nota. Exporte também (export function) os componentes reutilizáveis.
- Imports: react, react-dom, motion/react (Motion 12: motion.*, AnimatePresence, useSpring, useMotionValue, useTransform, useAnimate, layout, variants), qualquer pacote npm público (vem do esm.sh: d3-scale, d3-shape, date-fns, lucide-react, @number-flow/react…) e o módulo "casa" (abaixo). NÃO há imports locais (@/…, ./…): se o código colado importar peças do projeto (ex.: @/components/gauge), implemente-as no próprio arquivo mantendo exatamente a mesma API (nomes, props, valores padrão) e o visual que as props descrevem.
- Tailwind CSS v4 disponível; as cores do tema viram classes: bg-background, bg-card, bg-muted, text-foreground, text-muted-foreground, border-border, bg-primary, text-primary-foreground, text-destructive, text-chart-1…5 (e /opacidade, ex.: bg-foreground/5). Em SVG use "var(--foreground)", "var(--muted-foreground)", "var(--chart-1)" etc. Nunca cores fixas nem azul padrão: o tema muda (claro, bege, escuro).
- Não há rede (fetch bloqueado, imagens externas não carregam). A altura do iframe acompanha o conteúdo: não use h-screen/100vh.
- "use client" é desnecessário (é ignorado).
Qualidade e estilo (nível de biblioteca de componentes, como shadcn/bklit):
- Siga o estilo do código que a pessoa colar: mesma API composta (ex.: <Gauge> com filhos <GaugeTicks/>, <GaugeNeedle/>, <GaugeHub/> compartilhando contexto via React.createContext), mesmos nomes de props, defaults e unidades. Se ela não colar código, use esse mesmo padrão: componentes pequenos, composáveis, props tipadas com interfaces e valores padrão.
- TypeScript estrito: interfaces para props, sem any, helpers puros (geometria, formatação) separados dos componentes, constantes nomeadas em vez de números mágicos.
- Animações com motion/react e molas: transition={{ type: "spring", visualDuration: 0.5, bounce: 0.1 }} (ou useSpring(valor, { visualDuration, bounce }) + .set() quando o valor mudar). Respeite useReducedMotion(). Entradas suaves (initial/animate), AnimatePresence para itens que entram/saem, layout para reordenar.
- Girar peças de SVG em volta de um ponto (ponteiros, agulhas): <motion.g style={{ rotate: valor, transformBox: "view-box", transformOrigin: \`\${cx}px \${cy}px\` }}> com a peça desenhada no lugar (apontando para cima a partir do centro). Não use o atributo transform com motion values.
- SVG responsivo com viewBox (w-full, max-w-*), texto com tabular-nums quando mostrar números, acessível (role/aria-label, botões de verdade).
- Visual limpo e discreto, estilo Notion: fundo transparente, cartões rounded-xl border bg-card, espaçamento generoso, tipografia pequena e legível; funciona em 360px de largura. Textos da interface em português do Brasil.
- Se o componente colado recebe props (ex.: value), o export default mostra-o vivo: com dados reais quando fizer sentido (ex.: relógio com a hora atual) ou com valores animados e controles simples (slider, botões) para a pessoa testar.
- Trate carregamento, erro e estado vazio.
Módulo "casa" (import { casa, useBlockState, useView, useTheme, useCasa } from "casa"):
- useBlockState(inicial) → [valor, setValor, pronto]: estado do bloco salvo na nota (JSON, máx. 50 KB), sempre permitido. Use para tudo que a pessoa digita/marca.
- useCasa(async (casa) => …, deps) → { data, error, loading }: carrega dados das notas/bases.
- useTheme() → { vars (cores hex), dark, font }: para bibliotecas que exigem cores fixas.
- useView() → { data, error, update, open }: só em VISUALIZAÇÕES PERSONALIZADAS de uma base (o pedido dirá); data = {name, columns:[{name,type,options}], titleColumn, rows:[{id, pageId, title, cells:{<nome da coluna>: texto}}], totalRows} com filtros/ordem/busca da visualização, recarregado sozinho quando os dados mudam; update(rowId, {<coluna>: valor}) altera células (texto; múltiplos separados por ", "; caixa de seleção "Yes"/"No"; datas "YYYY-MM-DD"); open(rowId) abre a página da linha.
- casa.notes.list() → [{id, title, folder, icon, parentId, updatedAt}] e casa.notes.get(idOuTitulo) → {…, content (Markdown)} (exigem ACCESS notes); casa.openNote(idOuTitulo) (ACCESS notes).
- casa.databases.list() → [{id, name, noteId, noteTitle, columns, rowCount}] e casa.databases.get(idOuNome) → {id, name, columns:[{name,type,options}], titleColumn, rows:[{id, pageId, title, cells}]} (exigem ACCESS databases). Valores vêm como texto; múltiplos separados por ", ".
Se receber o código atual, devolva o arquivo COMPLETO já alterado, mantendo o estilo.`,
};

// Names and roles: letters, digits, spaces and light punctuation only
const NOT_NAME_CHARS = /[^\p{L}\p{N} .,'’()&/-]/gu;

/** Who is using the panel (set in Configurações); short, plain text only. */
function userBlock(user: ChatRequest["user"]) {
  const clean = (v: unknown, max: number) =>
    typeof v === "string"
      ? v.replace(NOT_NAME_CHARS, "").trim().slice(0, max)
      : "";
  const name = clean(user?.name, 60);
  if (!name) {
    return null;
  }
  const role = clean(user?.role, 60);
  return `A pessoa usando o painel agora se chama ${name}${role ? ` (${role})` : ""}. Trate-a pelo primeiro nome.`;
}

type BetaParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];
type BetaMessage = Anthropic.Beta.BetaMessage;

interface Connectors {
  notion: { token: string } | null;
  github: { token: string; login: string } | null;
  google: { token: string; email: string; youtube: boolean } | null;
  gmail: boolean;
  drive: boolean;
  /** Public YouTube data; needs only the server's API key. */
  youtube: boolean;
  /** Central database (Convex) tools; needs the access code. */
  panel: boolean;
  /** WhatsApp bridge, only for a browser that entered the access code. */
  whatsapp: boolean;
  /** Telegram account (Convex session); needs the access code too. */
  telegram: boolean;
  /** MetaTrader server (Convex config); needs the access code too. */
  metatrader: boolean;
  notices: string[];
  cookies: string[];
}

const encoder = new TextEncoder();

const NO_CREDITS_TEXT =
  "⚠️ Sem créditos na API do Claude. Respondendo em modo demonstração.";
const NO_CREDITS = /credit balance|billing|insufficient.*(credit|fund)/i;

/** True when the account has no credits left (400 "credit balance is too low"). */
function isOutOfCredits(error: unknown) {
  return error instanceof Anthropic.APIError && NO_CREDITS.test(error.message);
}

function errorMessage(error: unknown) {
  if (error instanceof Anthropic.APIConnectionError) {
    return "Não foi possível conectar à API do Claude. Tente novamente.";
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return "Chave da API inválida. Verifique ANTHROPIC_API_KEY no Vercel.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Limite de uso atingido. Tente novamente em instantes.";
  }
  if (error instanceof Anthropic.APIError) {
    return `Erro da API (${error.status}): ${error.message}`;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Erro ao falar com a IA.";
}

function connectorProblem(name: string, status: string) {
  if (status === "revoked") {
    return `A conexão com o ${name} expirou ou foi removida. Conecte novamente em Conectores.`;
  }
  if (status === "unavailable") {
    return `Não foi possível falar com o ${name} agora; respondi sem ele.`;
  }
  return null;
}

function isModel(id: string | undefined): id is AiModelId {
  return AI_MODELS.some((m) => m.id === id);
}

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const MAX_IMAGES = 10;
const MAX_IMAGE_B64 = 5_000_000;

type HistoryMessage = Anthropic.Beta.BetaMessageParam;
type ImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/** Valid photos of a message, as image blocks (newest messages get priority). */
function imageBlocks(
  images: NonNullable<ChatRequest["messages"]>[number]["images"],
  budget: { left: number }
) {
  const blocks: Anthropic.Beta.BetaImageBlockParam[] = [];
  for (const img of images ?? []) {
    if (
      budget.left > 0 &&
      typeof img.data === "string" &&
      img.data.length > 0 &&
      img.data.length <= MAX_IMAGE_B64 &&
      IMAGE_TYPES.has(img.media_type ?? "")
    ) {
      budget.left -= 1;
      blocks.push({
        type: "image",
        source: {
          type: "base64",
          media_type: img.media_type as ImageMediaType,
          data: img.data,
        },
      });
    }
  }
  return blocks;
}

function sanitizeHistory(messages: ChatRequest["messages"]): HistoryMessage[] {
  const kept = (messages ?? [])
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        (m.content.trim().length > 0 ||
          (m.role === "user" && (m.images?.length ?? 0) > 0))
    )
    .slice(-MAX_MESSAGES);
  const budget = { left: MAX_IMAGES };
  // Walk newest → oldest so recent photos win the image budget
  const out: HistoryMessage[] = [];
  for (let i = kept.length - 1; i >= 0; i--) {
    const m = kept[i];
    if (!m) {
      continue;
    }
    const text = m.content.slice(0, MAX_CHARS);
    const images = m.role === "user" ? imageBlocks(m.images, budget) : [];
    out.unshift(
      images.length > 0
        ? {
            role: m.role,
            content: [
              ...images,
              { type: "text", text: text || "Analise esta imagem." },
            ],
          }
        : { role: m.role, content: text || "(imagem)" }
    );
  }
  return out;
}

async function resolveNotion(request: NextRequest, out: Connectors) {
  const fresh = await ensureFreshToken(request);
  if (fresh.status === "ok") {
    out.notion = { token: fresh.token };
    if (fresh.updated) {
      const sealed = await sealConnection(fresh.updated);
      const opts = cookieOptions(request, sealed.maxAge);
      out.cookies.push(
        `${CONNECTION_COOKIE}=${sealed.value}; Path=${opts.path}; Max-Age=${opts.maxAge}; HttpOnly; SameSite=Lax${opts.secure ? "; Secure" : ""}`
      );
    }
    return;
  }
  if (fresh.status === "revoked") {
    out.cookies.push(
      `${CONNECTION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
  const notice = connectorProblem("Notion", fresh.status);
  if (notice) {
    out.notices.push(notice);
  }
}

async function resolveGoogle(
  request: NextRequest,
  out: Connectors,
  wants: { gmail: boolean; drive: boolean }
) {
  const session = await googleSession(request);
  if (session.status === "ok") {
    out.google = {
      token: session.token,
      email: session.email,
      youtube: session.youtube,
    };
    out.gmail = wants.gmail;
    out.drive = wants.drive;
    if (session.updated) {
      out.cookies.push(
        googleCookieHeader(request, await sealGoogleConnection(session.updated))
      );
    }
    return;
  }
  if (session.status === "revoked") {
    out.cookies.push(googleCookieHeader(request, null));
  }
  const notice = connectorProblem("Google", session.status);
  if (notice) {
    out.notices.push(notice);
  }
}

/** Only connectors this browser linked and the user switched on. */
async function resolveConnectors(
  request: NextRequest,
  requested: string[] | undefined
) {
  const out: Connectors = {
    notion: null,
    github: null,
    google: null,
    gmail: false,
    drive: false,
    youtube: Boolean(requested?.includes("youtube") && youtubeAvailable()),
    panel: panelToolsAvailable() && (await hasAccess(request)),
    whatsapp: Boolean(
      requested?.includes("whatsapp") &&
        whatsappConfig() &&
        (await hasAccess(request))
    ),
    telegram: Boolean(
      requested?.includes("telegram") &&
        panelToolsAvailable() &&
        (await hasAccess(request))
    ),
    metatrader: Boolean(
      requested?.includes("metatrader") &&
        panelToolsAvailable() &&
        (await hasAccess(request))
    ),
    notices: [],
    cookies: [],
  };
  if (!connectorsSecret()) {
    return out;
  }
  // YouTube also works with the Google login alone (no server key)
  const wantsYoutube = requested?.includes("youtube") ?? false;
  const wants = {
    notion: requested?.includes("notion") ?? false,
    github: requested?.includes("github") ?? false,
    gmail: requested?.includes("gmail") ?? false,
    drive: requested?.includes("drive") ?? false,
  };
  await Promise.all([
    wants.notion ? resolveNotion(request, out) : null,
    wants.github
      ? readGithubConnection(request).then((g) => {
          out.github = g ? { token: g.token, login: g.login } : null;
        })
      : null,
    wants.gmail || wants.drive || wantsYoutube
      ? resolveGoogle(request, out, wants)
      : null,
  ]);
  if (wantsYoutube && out.google?.youtube) {
    out.youtube = true;
  }
  return out;
}

/** System instructions of each connector switched on for this turn. */
function connectorInstructions(c: Connectors, google: string) {
  return [
    c.notion ? NOTION_INSTRUCTIONS : "",
    google,
    c.github ? GITHUB_INSTRUCTIONS(c.github.login) : "",
    c.youtube ? YOUTUBE_INSTRUCTIONS : "",
    c.whatsapp ? WHATSAPP_INSTRUCTIONS : "",
    c.telegram ? TELEGRAM_INSTRUCTIONS : "",
    c.metatrader ? METATRADER_INSTRUCTIONS : "",
    c.panel ? PANEL_INSTRUCTIONS : "",
  ].filter(Boolean);
}

function buildParams(
  model: AiModelId,
  messages: Anthropic.Beta.BetaMessageParam[],
  c: Connectors,
  extras: string[]
): BetaParams {
  const isHaiku = model === "claude-haiku-4-5";
  const betas = [
    ...(isHaiku ? [] : ["server-side-fallback-2026-07-01"]),
    ...(c.notion || c.github ? ["mcp-client-2025-11-20"] : []),
  ];
  const google = c.google
    ? googleInstructions({
        gmail: c.gmail,
        drive: c.drive,
        email: c.google.email,
      })
    : "";
  const tools: BetaParams["tools"] = [
    ...(c.notion
      ? [{ type: "mcp_toolset" as const, mcp_server_name: "notion" }]
      : []),
    ...(c.github
      ? [{ type: "mcp_toolset" as const, mcp_server_name: "github" }]
      : []),
    ...(c.google ? googleTools({ gmail: c.gmail, drive: c.drive }) : []),
    ...(c.youtube ? youtubeTools(Boolean(c.google?.youtube)) : []),
    ...(c.whatsapp ? WHATSAPP_TOOLS : []),
    ...(c.telegram ? TELEGRAM_TOOLS : []),
    ...(c.metatrader ? METATRADER_TOOLS : []),
    ...(c.panel ? PANEL_TOOLS : []),
  ];
  return {
    model,
    max_tokens: 16_000,
    system: [
      // Frozen business snapshot → cacheable prefix across turns
      {
        type: "text",
        text: SYSTEM_PROMPT,
        cache_control: { type: "ephemeral" },
      },
      ...extras.map((text) => ({ type: "text" as const, text })),
      ...connectorInstructions(c, google).map((text) => ({
        type: "text" as const,
        text,
      })),
    ],
    messages,
    ...(betas.length > 0 ? { betas } : {}),
    ...(isHaiku
      ? {}
      : {
          // Opus 5.5 / Sonnet 5.5 think adaptively; effort tunes depth.
          // Server-side fallbacks re-run a refused request on another model.
          output_config: { effort: "medium" as const },
          fallbacks: "default" as const,
        }),
    ...(tools.length > 0 ? { tools } : {}),
    ...mcpServers(c),
  };
}

/** Remote MCP servers (Notion, GitHub) the Claude API connects to. */
function mcpServers(c: Connectors) {
  const servers = [
    ...(c.notion
      ? [
          {
            type: "url" as const,
            url: NOTION_MCP_URL,
            name: "notion",
            authorization_token: c.notion.token,
          },
        ]
      : []),
    ...(c.github
      ? [
          {
            type: "url" as const,
            url: GITHUB_MCP_URL,
            name: "github",
            authorization_token: c.github.token,
          },
        ]
      : []),
  ];
  return servers.length > 0 ? { mcp_servers: servers } : {};
}

/** Streams one request, forwarding text and tool activity. */
async function streamOnce(
  client: Anthropic,
  params: BetaParams,
  emit: (e: ChatStreamEvent) => void,
  signal: AbortSignal
) {
  const stream = client.beta.messages.stream(params, { signal });
  for await (const event of stream) {
    if (event.type === "content_block_start") {
      const block = event.content_block;
      if (block.type === "mcp_tool_use") {
        emit({ type: "tool", server: block.server_name, name: block.name });
      } else if (block.type === "mcp_tool_result") {
        emit({ type: "tool_done", error: Boolean(block.is_error) });
      } else if (block.type === "tool_use") {
        emit({
          type: "tool",
          server: toolServer(block.name),
          name: block.name,
        });
      }
    } else if (
      event.type === "content_block_delta" &&
      event.delta.type === "text_delta"
    ) {
      emit({ type: "text", text: event.delta.text });
    }
  }
  return stream.finalMessage();
}

function runClientTool(c: Connectors, name: string, input: unknown) {
  if (c.panel && isPanelTool(name)) {
    return runPanelTool(name, input);
  }
  if (c.whatsapp && isWhatsappTool(name)) {
    return runWhatsappTool(name, input);
  }
  if (c.telegram && isTelegramTool(name)) {
    return runTelegramTool(name, input);
  }
  if (c.metatrader && isMetatraderTool(name)) {
    return runMetatraderTool(name, input);
  }
  if (c.youtube && isYoutubeTool(name)) {
    return runYoutubeTool(
      name,
      input,
      c.google?.youtube ? c.google.token : undefined
    );
  }
  if (c.google && isGoogleTool(name)) {
    return runGoogleTool(c.google.token, name, input);
  }
  return Promise.resolve({
    content: `Ferramenta indisponível: ${name}`,
    isError: true,
  });
}

/** Runs the Gmail/Drive tool calls of one turn and returns their results. */
async function runClientTools(
  final: BetaMessage,
  c: Connectors,
  emit: (e: ChatStreamEvent) => void
) {
  const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
  for (const block of final.content) {
    if (block.type !== "tool_use") {
      continue;
    }
    const result = await runClientTool(c, block.name, block.input);
    emit({ type: "tool_done", error: result.isError });
    results.push({
      type: "tool_result",
      tool_use_id: block.id,
      content: result.content,
      is_error: result.isError,
    });
  }
  return results;
}

function stopNotice(reason: BetaMessage["stop_reason"]) {
  if (reason === "refusal") {
    return "Não consigo ajudar com esse pedido. Tente reformular a pergunta.";
  }
  if (reason === "max_tokens") {
    return "Resposta interrompida pelo limite de tamanho.";
  }
  return null;
}

async function runConversation(
  client: Anthropic,
  params: BetaParams,
  c: Connectors,
  emit: (e: ChatStreamEvent) => void,
  signal: AbortSignal
) {
  const messages = params.messages;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const final = await streamOnce(client, params, emit, signal);
    const content = final.content as Anthropic.Beta.BetaContentBlockParam[];
    if (final.stop_reason === "pause_turn") {
      // Append the paused turn unchanged and let the server continue
      messages.push({ role: "assistant", content });
      continue;
    }
    if (final.stop_reason === "tool_use") {
      const results = await runClientTools(final, c, emit);
      messages.push({ role: "assistant", content });
      messages.push({ role: "user", content: results });
      continue;
    }
    const notice = stopNotice(final.stop_reason);
    if (notice) {
      emit({ type: "notice", text: notice });
    }
    return;
  }
  emit({
    type: "notice",
    text: "Parei depois de muitas etapas com ferramentas. Peça para eu continuar se precisar.",
  });
}

/** Plain system text and the panel's own tools, for the Groq path. */
function groqInputs(params: BetaParams) {
  const system = (Array.isArray(params.system) ? params.system : [])
    .map((b) => b.text)
    .join("\n\n");
  const tools = (params.tools ?? []).filter(
    (t): t is Anthropic.Beta.BetaTool => "input_schema" in t
  );
  return { system, tools };
}

const GROQ_FALLBACK_NOTICE =
  "Sem créditos na Anthropic: respondendo com GPT-OSS 120B (Groq, grátis).";
const GROQ_MCP_NOTICE =
  "Notion e GitHub só funcionam com os modelos Claude; neste modelo eles ficam de fora.";

export async function POST(request: NextRequest) {
  const anthropicKey = Boolean(process.env.ANTHROPIC_API_KEY);
  if (!(anthropicKey || groqKey())) {
    return Response.json({ error: "missing_api_key" }, { status: 503 });
  }

  let body: ChatRequest;
  try {
    body = (await request.json()) as ChatRequest;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const model: AiModelId = isModel(body.model) ? body.model : DEFAULT_MODEL;
  const useGroq = isGroqModel(body.model) || !anthropicKey;
  const groqModel = isGroqModel(body.model) ? body.model : DEFAULT_GROQ_MODEL;
  const history = sanitizeHistory(body.messages);
  if (history.length === 0 || history[0]?.role !== "user") {
    return Response.json({ error: "invalid_messages" }, { status: 400 });
  }

  const connectors = await resolveConnectors(request, body.connectors);
  const extras = [
    userBlock(body.user),
    body.style ? STYLE_INSTRUCTIONS[body.style] : null,
  ].filter((t): t is string => Boolean(t));
  const params = buildParams(model, history, connectors, extras);
  const abort = new AbortController();

  const readable = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (e: ChatStreamEvent) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
      const viaGroq = () => {
        if (connectors.notion || connectors.github) {
          emit({ type: "notice", text: GROQ_MCP_NOTICE });
        }
        return runGroqConversation({
          model: groqModel,
          ...groqInputs(params),
          history,
          runTool: (name, input) => runClientTool(connectors, name, input),
          toolServer,
          emit,
          signal: abort.signal,
        });
      };
      for (const text of connectors.notices) {
        emit({ type: "notice", text });
      }
      try {
        if (useGroq) {
          await viaGroq();
        } else {
          await runConversation(
            new Anthropic(),
            params,
            connectors,
            emit,
            abort.signal
          );
        }
      } catch (error) {
        if (abort.signal.aborted) {
          return;
        }
        if (!useGroq && isOutOfCredits(error) && groqKey()) {
          emit({ type: "notice", text: GROQ_FALLBACK_NOTICE });
          await viaGroq().catch((e: unknown) =>
            emit({ type: "notice", text: `⚠️ ${errorMessage(e)}` })
          );
        } else {
          emit(
            isOutOfCredits(error)
              ? { type: "fallback", text: NO_CREDITS_TEXT }
              : { type: "notice", text: `⚠️ ${errorMessage(error)}` }
          );
        }
      } finally {
        controller.close();
      }
    },
    cancel() {
      abort.abort();
    },
  });

  const active = [
    connectors.notion ? "notion" : null,
    connectors.github ? "github" : null,
    connectors.gmail ? "gmail" : null,
    connectors.drive ? "drive" : null,
    connectors.youtube ? "youtube" : null,
    connectors.whatsapp ? "whatsapp" : null,
    connectors.telegram ? "telegram" : null,
    connectors.metatrader ? "metatrader" : null,
  ].filter(Boolean);
  const response = new Response(readable, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Model": useGroq ? groqModel : model,
      "X-Connectors": active.join(","),
    },
  });
  for (const cookie of connectors.cookies) {
    response.headers.append("Set-Cookie", cookie);
  }
  return response;
}
