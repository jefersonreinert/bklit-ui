import type { ServiceBrand } from "@/components/dashboard/service-logos";
import { BASE_PATH } from "@/lib/use-connectors";

/**
 * What every connector does and how to connect it, step by step: the cards
 * of the Conectores page and the panel that opens when one is clicked.
 */

export type ConnectorId =
  | "notion"
  | "github"
  | "google"
  | "youtube"
  | "whatsapp"
  | "telegram"
  | "metatrader"
  | "claude"
  | "chatgpt"
  | "grok";

export interface Step {
  title: string;
  text: string;
  /** Command or address to copy */
  code?: string;
  link?: { label: string; href: string };
}

export interface ConnectorInfo {
  id: ConnectorId;
  name: string;
  brands: ServiceBrand[];
  category: "IA" | "Documentos" | "Código" | "Google" | "Vídeo" | "Mensagens" | "Trading";
  tagline: string;
  about: string;
  features: string[];
  steps: Step[];
  /** How long the connection usually takes */
  time: string;
  /** Who does what / where data goes */
  privacy: string[];
  /** Page of the dashboard that uses it */
  open?: { label: string; href: string };
}

const origin = () =>
  typeof window === "undefined" ? "" : window.location.origin;

export const CONNECTORS: ConnectorInfo[] = [
  {
    id: "notion",
    name: "Notion",
    brands: ["notion"],
    category: "Documentos",
    tagline: "Fichas técnicas, POPs e atas para o assistente.",
    about:
      "Servidor MCP oficial do Notion. O assistente pesquisa, lê e, com a sua confirmação, cria ou edita páginas. Ele vê exatamente o que você vê no Notion.",
    features: [
      "Buscar fichas técnicas, POPs e atas",
      "Resumir páginas e bases de dados",
      "Criar páginas (ex.: relatório do mês)",
      "Comentar e atualizar documentos",
    ],
    steps: [
      {
        title: "Toque em Conectar",
        text: "Abre a tela oficial do Notion. Não precisa criar integração nem copiar token.",
      },
      {
        title: "Entre na sua conta",
        text: "Use a mesma conta do workspace do restaurante.",
      },
      {
        title: "Escolha as páginas",
        text: "Marque as páginas e bases que o assistente pode ver. Você pode mudar isso depois em Configurações → Conexões no Notion.",
      },
      {
        title: "Pronto",
        text: "Volte para cá: o card mostra Conectado. Pergunte ao assistente, por exemplo: “resuma a ata da última reunião”.",
      },
    ],
    time: "1 minuto",
    privacy: [
      "O acesso fica salvo só neste navegador.",
      "Criar ou editar páginas sempre pede o seu sim no chat.",
      "Desconecte quando quiser aqui ou no próprio Notion.",
    ],
    open: { label: "Abrir assistente", href: `${BASE_PATH}/ia/` },
  },
  {
    id: "github",
    name: "GitHub",
    brands: ["github"],
    category: "Código",
    tagline: "Repositórios, issues, pull requests e Actions.",
    about:
      "Servidor MCP oficial do GitHub. O assistente trabalha nos seus repositórios e pede confirmação antes de alterar qualquer coisa.",
    features: [
      "Ler código, buscar arquivos e explicar repositórios",
      "Criar e responder issues e pull requests",
      "Criar branches, commits e editar arquivos",
      "Ver e reexecutar o GitHub Actions",
    ],
    steps: [
      {
        title: "Gere um token",
        text: "O link abre o GitHub com as permissões já marcadas (repo, workflow, read:org, gist).",
        link: {
          label: "Gerar token no GitHub",
          href: "https://github.com/settings/tokens/new?scopes=repo,workflow,read:org,gist&description=Casa%20Brasa%20%E2%80%94%20Assistente%20IA",
        },
      },
      {
        title: "Escolha a validade",
        text: "90 dias é um bom equilíbrio. Toque em “Generate token” e copie o código (ghp_…).",
      },
      {
        title: "Cole abaixo e conecte",
        text: "O painel verifica o token no GitHub e mostra o seu @usuário quando estiver certo.",
      },
    ],
    time: "2 minutos",
    privacy: [
      "O token fica criptografado neste navegador e só é enviado ao GitHub.",
      "Cada alteração (commit, issue, PR) pede o seu sim.",
      "Para revogar: GitHub → Settings → Developer settings → Tokens.",
    ],
    open: { label: "Abrir assistente", href: `${BASE_PATH}/ia/` },
  },
  {
    id: "google",
    name: "Google",
    brands: ["gmail", "drive"],
    category: "Google",
    tagline: "Gmail, Drive, Agenda, Planilhas e Documentos.",
    about:
      "Um login do Google libera a página E-mail e dá ao assistente acesso ao Gmail, ao Drive e às outras APIs ativas no seu projeto do Google (Agenda, Planilhas, Documentos, Contatos, Tarefas).",
    features: [
      "Ler, responder e enviar e-mails na página E-mail",
      "Assistente resume e-mails de fornecedores e reservas",
      "Assistente escreve e envia e-mails depois do seu sim",
      "Drive, Agenda, Planilhas, Documentos, Contatos e Tarefas",
    ],
    steps: [
      {
        title: "Crie um projeto no Google Cloud",
        text: "No topo do console: Selecionar projeto → Novo projeto (ex.: Casa Brasa) → Criar. Depois abra APIs e serviços → Biblioteca e ative a Gmail API e a Google Drive API (e, se quiser, Calendar, Sheets, Docs, People e Tasks).",
        link: { label: "Abrir Google Cloud Console", href: "https://console.cloud.google.com/projectcreate" },
      },
      {
        title: "Configure a tela de consentimento",
        text: "Google Auth Platform → Começar: nome do app Casa Brasa, o seu e-mail de suporte, público Externo. Em Público → Usuários de teste, adicione o seu próprio Gmail.",
        link: { label: "Abrir Google Auth Platform", href: "https://console.cloud.google.com/auth/overview" },
      },
      {
        title: "Crie o ID do cliente OAuth",
        text: "Google Auth Platform → Clientes → Criar cliente → tipo Aplicativo da Web. Em URIs de redirecionamento autorizados, cole este endereço (é o do app de desktop):",
        code: `${origin() || "http://localhost:3004"}${BASE_PATH}/api/connectors/google/callback/`,
        link: { label: "Abrir Clientes OAuth", href: "https://console.cloud.google.com/auth/clients" },
      },
      {
        title: "Guarde o ID e a chave secreta no app",
        text: "Copie o ID do cliente e a Chave secreta do cliente. No app de desktop, abra o arquivo apps/dashboard/.env.local e acrescente estas duas linhas com os seus valores; depois reinicie o painel (pnpm dev). Na versão do Vercel, as mesmas duas variáveis vão em Settings → Environment Variables, com o endereço do site no passo 3.",
        code: "GOOGLE_CLIENT_ID=cole-o-id-aqui\nGOOGLE_CLIENT_SECRET=cole-a-chave-aqui",
      },
      {
        title: "Conecte com Google",
        text: "Clique em Conectar com Google abaixo. No app de desktop o login abre no seu navegador (o Google não deixa entrar dentro de apps); escolha a conta, aceite o aviso de app não verificado (é o seu próprio app) e marque todas as permissões. A conexão aparece no app sozinha.",
      },
    ],    time: "10 minutos (uma vez)",
    privacy: [
      "O acesso fica salvo só neste navegador.",
      "Nenhum e-mail é enviado sem o seu sim.",
      "Revogue em myaccount.google.com → Segurança → Apps conectados.",
      "Enquanto o app estiver em modo Teste no Google, o login vale 7 dias: depois é só clicar em Conectar de novo.",
    ],
    open: { label: "Abrir E-mail", href: `${BASE_PATH}/email/` },
  },
  {
    id: "youtube",
    name: "YouTube",
    brands: ["youtube"],
    category: "Vídeo",
    tagline: "Pesquisa, playlists, comentários e transcrições.",
    about:
      "Pesquisa vídeos de qualquer canal, detalhes, duração, playlists completas e comentários. Usa a chave do servidor; a conta é opcional.",
    features: [
      "Buscar vídeos e canais",
      "Playlists completas e comentários",
      "Transcrição completa (com Gemini)",
      "Suas playlists privadas, inscrições e curtidos (com login)",
    ],
    steps: [
      {
        title: "Crie a chave da YouTube Data API v3",
        text: "No Google Cloud Console: APIs e serviços → Biblioteca → YouTube Data API v3 → Ativar → Credenciais → Chave de API.",
        link: { label: "Abrir Google Cloud Console", href: "https://console.cloud.google.com/apis/library/youtube.googleapis.com" },
      },
      {
        title: "Adicione no Vercel",
        text: "Variável YOUTUBE_API_KEY e faça um novo deploy.",
        code: "YOUTUBE_API_KEY",
      },
      {
        title: "Opcional: transcrições",
        text: "Crie uma chave em aistudio.google.com → Get API key e adicione GEMINI_API_KEY no Vercel.",
        link: { label: "Abrir AI Studio", href: "https://aistudio.google.com/" },
      },
      {
        title: "Opcional: sua conta",
        text: "Conecte pelo login do Google para ver playlists privadas, inscrições e vídeos curtidos.",
      },
    ],
    time: "5 minutos",
    privacy: [
      "A chave fica só no servidor (Vercel).",
      "O login da conta é opcional e só lê.",
    ],
    open: { label: "Abrir YouTube", href: `${BASE_PATH}/youtube/` },
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    brands: ["whatsapp"],
    category: "Mensagens",
    tagline: "Leia e responda conversas no painel.",
    about:
      "O seu WhatsApp como aparelho conectado (whatsapp-web.js), rodando num servidor gratuito (Render). O assistente pode ler e resumir, mas não envia nada sozinho.",
    features: [
      "Ler e responder conversas no app",
      "Assistente lê e resume conversas",
      "Fotos, áudios e documentos",
      "Código de acesso por aparelho",
    ],
    steps: [
      {
        title: "Publique a ponte no Render",
        text: "Crie um Web Service (Docker) apontando para a pasta services/whatsapp-bridge do repositório.",
        link: { label: "Abrir Render", href: "https://dashboard.render.com/" },
      },
      {
        title: "Configure as variáveis no Vercel",
        text: "Adicione WHATSAPP_BRIDGE_URL (endereço do Render), WHATSAPP_BRIDGE_SECRET (um texto longo aleatório, igual nos dois lados) e WHATSAPP_ACCESS_CODE (o código para liberar cada aparelho).",
      },
      {
        title: "Escaneie o QR Code",
        text: "Abra a página WhatsApp do painel. No celular: WhatsApp → Aparelhos conectados → Conectar um aparelho.",
      },
      {
        title: "Libere este aparelho",
        text: "Digite o código de acesso uma vez por navegador.",
      },
    ],
    time: "15 minutos (uma vez)",
    privacy: [
      "Não é oficial: o WhatsApp pode restringir contas que automatizam mensagens.",
      "Só é enviado o que você digita.",
      "Encerre a sessão em WhatsApp → Aparelhos conectados.",
    ],
    open: { label: "Abrir WhatsApp", href: `${BASE_PATH}/whatsapp/` },
  },
  {
    id: "telegram",
    name: "Telegram",
    brands: ["telegram"],
    category: "Mensagens",
    tagline: "Sua conta pessoal: conversas, grupos e canais.",
    about:
      "A sua conta pessoal do Telegram (MTProto, como o mcp-telegram), com dezenas de ferramentas no painel e no Assistente IA. Não é um bot: age como você.",
    features: [
      "Ler, buscar e responder conversas, grupos e canais",
      "Enviar arquivos, fotos, áudios, enquetes e agendadas",
      "Contatos, reações, figurinhas, stories, pastas e tópicos",
      "Administração de grupos, estatísticas e privacidade",
    ],
    steps: [
      {
        title: "Libere o painel",
        text: "O Telegram usa o banco central (Convex): digite o código de acesso do painel se ele pedir.",
      },
      {
        title: "Entre com o número ou QR Code",
        text: "Use o número com DDI (+55…). O Telegram envia um código para o app; se tiver verificação em duas etapas, digite a senha da nuvem.",
      },
      {
        title: "Escolha o que o assistente pode fazer",
        text: "Por padrão ele só lê. Ligue “Assistente pode enviar e alterar” se quiser que ele envie (sempre pedindo confirmação).",
      },
    ],
    time: "2 minutos",
    privacy: [
      "A sessão fica só no servidor (Convex).",
      "Encerre quando quiser em Telegram → Configurações → Dispositivos.",
      "Respeite os termos do Telegram: a conta age como você.",
    ],
    open: { label: "Abrir Telegram", href: `${BASE_PATH}/telegram/` },
  },
  {
    id: "metatrader",
    name: "MetaTrader 5",
    brands: ["metatrader"],
    category: "Trading",
    tagline: "Conta, ordens, cotações e histórico do MT5.",
    about:
      "A sua conta MT5 pelo metatrader-mcp-server. O servidor roda no seu PC ou VPS Windows, junto do terminal MT5, e o painel conversa com ele por HTTPS.",
    features: [
      "Conta: saldo, capital, margem, alavancagem",
      "Ordens a mercado e pendentes, SL/TP, fechar e cancelar",
      "Preços, velas, símbolos e histórico",
      "Cotações ao vivo (WebSocket) e Assistente IA",
    ],
    steps: [
      {
        title: "Permita negociação algorítmica",
        text: "No MT5: Ferramentas → Opções → Expert Advisors → marque “Permitir negociação algorítmica”.",
      },
      {
        title: "Instale o servidor",
        text: "No PC/VPS com o MT5 (o servidor ainda não funciona com o mcp 2.x):",
        code: 'pip install metatrader-mcp-server "mcp<2"',
      },
      {
        title: "Rode o servidor",
        text: "Com os dados da sua conta:",
        code: "metatrader-mcp-server --login … --password … --server … --transport streamable-http --host 127.0.0.1 --port 8080",
      },
      {
        title: "Exponha com HTTPS e autenticação",
        text: "Ex.: Cloudflare Tunnel + Cloudflare Access (token de serviço). Cole o endereço …/mcp e os cabeçalhos no formulário abaixo.",
        code: "cloudflared tunnel --url http://127.0.0.1:8080",
      },
      {
        title: "Teste e escolha as permissões",
        text: "Toque em Testar conexão. Ordens pelo painel e pelo assistente ficam desligadas até você ligar.",
      },
    ],
    time: "20 minutos (uma vez)",
    privacy: [
      "Endereço e cabeçalhos ficam só no servidor (Convex).",
      "Cada ordem pede confirmação.",
      "Nunca deixe o servidor MCP sem autenticação na internet.",
    ],
    open: { label: "Abrir MetaTrader", href: `${BASE_PATH}/metatrader/` },
  },
  {
    id: "claude",
    name: "Claude",
    brands: ["claude"],
    category: "IA",
    tagline: "Chave da API da Anthropic para o Claude.",
    about:
      "Uma chave da API da Anthropic deixa o app usar o Claude (Opus, Sonnet, Haiku) para reconhecer produtos por foto e como reserva dos outros provedores. É diferente do login do Claude Code usado no terminal e no TUI.",
    features: [
      "Reconhecer produtos por foto no POS",
      "Reserva automática quando outro provedor falhar",
      "Escolher o modelo (Opus, Sonnet ou Haiku)",
      "Testar a conexão e ver a lista de modelos da conta",
    ],
    steps: [
      {
        title: "Entre no Claude Console",
        text: "Crie a conta (é separada do claude.ai) e adicione créditos em Billing.",
        link: { label: "Abrir Claude Console", href: "https://platform.claude.com/" },
      },
      {
        title: "Crie uma chave",
        text: "Settings → API keys → Create key. Copie a chave (começa com sk-ant-); ela só aparece uma vez.",
        link: { label: "Abrir API keys", href: "https://platform.claude.com/settings/keys" },
      },
      {
        title: "Cole a chave abaixo",
        text: "Clique em Salvar: o app testa na hora e carrega os modelos.",
      },
    ],
    time: "2 minutos",
    privacy: [
      "A chave fica no servidor, criptografada (AES-256-GCM); aqui só aparecem os 4 últimos caracteres.",
      "Cada uso gasta créditos da sua conta da Anthropic.",
      "Para salvar chaves, entre no painel com o código de acesso.",
    ],
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    brands: ["openai"],
    category: "IA",
    tagline: "Chave da API da OpenAI (GPT).",
    about:
      "Uma chave da API da OpenAI deixa o app usar os modelos GPT para reconhecer produtos por foto, como principal ou como reserva dos outros provedores.",
    features: [
      "Reconhecer produtos por foto no POS",
      "Reserva automática quando outro provedor falhar",
      "Escolher o modelo (GPT-5, GPT-5 mini…)",
      "Testar a conexão e ver a lista de modelos da conta",
    ],
    steps: [
      {
        title: "Entre na plataforma da OpenAI",
        text: "É separada da assinatura do ChatGPT: adicione créditos em Settings → Billing.",
        link: { label: "Abrir OpenAI Platform", href: "https://platform.openai.com/" },
      },
      {
        title: "Crie uma chave",
        text: "API keys → Create new secret key. Copie a chave (começa com sk-); ela só aparece uma vez.",
        link: { label: "Abrir API keys", href: "https://platform.openai.com/api-keys" },
      },
      {
        title: "Cole a chave abaixo",
        text: "Clique em Salvar: o app testa na hora e carrega os modelos.",
      },
    ],
    time: "2 minutos",
    privacy: [
      "A chave fica no servidor, criptografada (AES-256-GCM); aqui só aparecem os 4 últimos caracteres.",
      "Cada uso gasta créditos da sua conta da OpenAI.",
      "Para salvar chaves, entre no painel com o código de acesso.",
    ],
  },
  {
    id: "grok",
    name: "Grok",
    brands: ["grok"],
    category: "IA",
    tagline: "Chave da API da xAI (Grok).",
    about:
      "Uma chave da API da xAI deixa o app usar o Grok para reconhecer produtos por foto, como principal ou como reserva dos outros provedores.",
    features: [
      "Reconhecer produtos por foto no POS",
      "Reserva automática quando outro provedor falhar",
      "Escolher o modelo do Grok",
      "Testar a conexão e ver a lista de modelos da conta",
    ],
    steps: [
      {
        title: "Entre no console da xAI",
        text: "Crie a conta e adicione créditos.",
        link: { label: "Abrir console da xAI", href: "https://console.x.ai/" },
      },
      {
        title: "Crie uma chave",
        text: "API Keys → Create API key. Copie a chave (começa com xai-); ela só aparece uma vez.",
      },
      {
        title: "Cole a chave abaixo",
        text: "Clique em Salvar: o app testa na hora e carrega os modelos.",
      },
    ],
    time: "2 minutos",
    privacy: [
      "A chave fica no servidor, criptografada (AES-256-GCM); aqui só aparecem os 4 últimos caracteres.",
      "Cada uso gasta créditos da sua conta da xAI.",
      "Para salvar chaves, entre no painel com o código de acesso.",
    ],
  },
];