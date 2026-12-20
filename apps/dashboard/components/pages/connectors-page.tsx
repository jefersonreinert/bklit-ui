"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { ServiceTile } from "@/components/dashboard/service-logos";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { appLocale } from "@/lib/i18n/locale";
import { Icon, type IconName } from "@/lib/icons";
import {
  BASE_PATH,
  type ConnectorsStatus,
  googleStartUrl,
  notionStartUrl,
  useConnectors,
} from "@/lib/use-connectors";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { CONNECTORS, type ConnectorId, type ConnectorInfo, type Step } from "./connectors-catalog";
import { AiProvidersCard } from "@/components/pages/settings-ai-providers";
import { useMtStatus } from "./metatrader/mt-shared";
import { TelegramProvider, useTelegramStatus } from "./telegram/telegram-shared";
import { GithubCard } from "./connectors-github-card";
import { MetatraderCard } from "./connectors-metatrader-card";
import { TelegramCard } from "./connectors-telegram-card";

const ERRORS: Record<string, string> = {
  missing_secret:
    "Falta configurar CONNECTORS_SECRET no Vercel (um texto aleatório com 16+ caracteres). Depois faça um novo deploy.",
  notion_unavailable:
    "Não foi possível falar com o Notion agora. Tente novamente em instantes.",
  access_denied: "A conexão foi cancelada na tela do Notion.",
  expired: "A tentativa de conexão expirou. Clique em Conectar novamente.",
  state_mismatch:
    "A resposta do serviço não confere com esta sessão. Tente novamente.",
  missing_google_client:
    "Falta configurar GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no Vercel (veja o passo a passo no card do Google).",
  missing_scopes:
    "Marque as permissões do Gmail e do Drive na tela do Google para o painel funcionar.",
};

const CONNECTED: Record<string, string> = {
  notion: "Notion conectado com sucesso.",
  google: "Google conectado: Gmail e Drive já estão disponíveis.",
};

interface Banner {
  tone: "ok" | "error";
  text: string;
}

/** Reads ?connected= / ?error= once, then cleans the URL. */
function useRedirectBanner() {
  const [banner, setBanner] = useState<Banner | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const error = params.get("error");
    const connected = CONNECTED[params.get("connected") ?? ""];
    if (connected) {
      setBanner({ tone: "ok", text: connected });
    } else if (error) {
      setBanner({
        tone: "error",
        text: ERRORS[error] ?? `Não foi possível conectar (${error}).`,
      });
    }
    // google_handoff: the desktop app's Google login, handled by GoogleHandoff
    if (params.size > 0 && !params.has("google_handoff")) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  return banner;
}

function StatusBadge({ connected }: { connected: boolean }) {
  return connected ? (
    <Badge variant="secondary">
      <Icon name="IconCircleCheck" />
      Conectado
    </Badge>
  ) : (
    <Badge variant="outline">Não conectado</Badge>
  );
}

function NotionCard({
  status,
  onDisconnect,
}: {
  status: ConnectorsStatus | null;
  onDisconnect: () => void;
}) {
  const connected = status?.notion.connected ?? false;
  const since = status?.notion.connectedAt
    ? new Date(status.notion.connectedAt).toLocaleDateString(appLocale())
    : null;
  let action = (
    <Button disabled size="sm" variant="outline">
      Carregando…
    </Button>
  );
  if (status && !status.available) {
    action = (
      <Button disabled size="sm" variant="outline">
        Indisponível nesta versão
      </Button>
    );
  } else if (connected) {
    action = (
      <Button onClick={onDisconnect} size="sm" variant="outline">
        Desconectar
      </Button>
    );
  } else if (status) {
    action = (
      <Button
        nativeButton={false}
        render={<a href={notionStartUrl()} />}
        size="sm"
      >
        Conectar
      </Button>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3">
        <ServiceTile brand="notion" />
        <div className="min-w-0 flex-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            Notion
            <StatusBadge connected={connected} />
          </CardTitle>
          <CardDescription>
            Servidor MCP oficial do Notion. O assistente pode pesquisar, ler e —
            com a sua confirmação — criar ou editar páginas.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="grid gap-2 text-muted-foreground text-sm sm:grid-cols-2">
          {[
            "Buscar fichas técnicas, POPs e atas",
            "Resumir páginas e bases de dados",
            "Criar páginas (ex.: relatório do mês)",
            "Comentar e atualizar documentos",
          ].map((t) => (
            <li className="flex items-center gap-2" key={t}>
              <Icon className="size-4 shrink-0" name="IconCheckmark1Small" />
              {t}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="text-muted-foreground text-xs">
            {connected && since
              ? `Conectado em ${since}. O acesso fica salvo neste navegador.`
              : "Sem token nem integração: basta entrar com a sua conta. O assistente vê o mesmo que você vê no Notion."}
          </p>
          {action}
        </div>
      </CardContent>
    </Card>
  );
}

function GoogleSetupSteps() {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-muted-foreground text-sm">
      <li>
        Em <span className="text-foreground">console.cloud.google.com</span>,
        crie um projeto e ative a <b>Gmail API</b> e a <b>Google Drive API</b>.
      </li>
      <li>
        Em <b>Google Auth Platform</b>, configure a tela de consentimento
        (Externo) e adicione o seu e-mail como <b>usuário de teste</b>.
      </li>
      <li>
        Crie um <b>ID do cliente OAuth</b> do tipo &quot;Aplicativo da Web&quot;
        com este URI de redirecionamento:
        <code className="mt-1 block break-all rounded bg-muted px-2 py-1 text-foreground text-xs">
          {typeof window === "undefined"
            ? "/api/connectors/google/callback/"
            : `${window.location.origin}${BASE_PATH}/api/connectors/google/callback/`}
        </code>
      </li>
      <li>
        No Vercel, adicione <code>GOOGLE_CLIENT_ID</code> e{" "}
        <code>GOOGLE_CLIENT_SECRET</code> e faça um novo deploy.
      </li>
    </ol>
  );
}

function GoogleCard({
  status,
  onDisconnect,
}: {
  status: ConnectorsStatus | null;
  onDisconnect: () => void;
}) {
  const google = status?.google;
  const connected = google?.connected ?? false;
  let action = (
    <Button disabled size="sm" variant="outline">
      Carregando…
    </Button>
  );
  if (status && !status.available) {
    action = (
      <Button disabled size="sm" variant="outline">
        Indisponível nesta versão
      </Button>
    );
  } else if (connected) {
    action = (
      <span className="flex flex-wrap gap-2">
        {google?.full ? null : (
          <Button
            nativeButton={false}
            render={<a href={googleStartUrl()} />}
            size="sm"
          >
            Reconectar e liberar tudo
          </Button>
        )}
        <Button onClick={onDisconnect} size="sm" variant="outline">
          Desconectar
        </Button>
      </span>
    );
  } else if (google && !google.available) {
    action = (
      <Button disabled size="sm" variant="outline">
        Configuração pendente
      </Button>
    );
  } else if (status) {
    action = (
      <Button
        nativeButton={false}
        render={<a href={googleStartUrl()} />}
        size="sm"
      >
        Conectar com Google
      </Button>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3">
        <span className="flex shrink-0 -space-x-2">
          <ServiceTile brand="gmail" />
          <ServiceTile brand="drive" />
        </span>
        <div className="min-w-0 flex-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            Google (Gmail, Drive e mais)
            <StatusBadge connected={connected} />
          </CardTitle>
          <CardDescription>
            Um login do Google libera a página E-mail e dá ao assistente acesso
            ao Gmail, ao Drive e às outras APIs ativas no seu projeto do Google
            (Agenda, Planilhas, Documentos, Contatos, Tarefas…).
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="grid gap-2 text-muted-foreground text-sm sm:grid-cols-2">
          {[
            "Ler, responder e enviar e-mails na página E-mail",
            "Assistente resume e-mails de fornecedores e reservas",
            "Assistente escreve e envia e-mails depois do seu sim",
            "Drive, Agenda, Planilhas, Documentos, Contatos e Tarefas",
          ].map((t) => (
            <li className="flex items-center gap-2" key={t}>
              <Icon className="size-4 shrink-0" name="IconCheckmark1Small" />
              {t}
            </li>
          ))}
        </ul>
        {google && !google.available && status?.available ? (
          <div className="rounded-xl border bg-muted/30 p-4">
            <p className="mb-2 font-medium text-sm">
              Configuração única no Google Cloud
            </p>
            <GoogleSetupSteps />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="text-muted-foreground text-xs">
            {googleNote(connected, google?.full, google?.email)}
          </p>
          {action}
        </div>
      </CardContent>
    </Card>
  );
}

function googleNote(connected: boolean, full?: boolean, email?: string) {
  if (!connected) {
    return "Você vai escolher a conta e confirmar as permissões na tela do Google.";
  }
  return full
    ? `Conectado como ${email ?? "sua conta"}. O acesso fica salvo neste navegador.`
    : "Há permissões novas (Agenda, Planilhas, Drive com edição…): reconecte para liberar.";
}

function YoutubeCard({ status }: { status: ConnectorsStatus | null }) {
  const yt = status?.youtube;
  const ready = yt?.available ?? false;
  // The Google login with YouTube access is enough for the assistant
  const account = status?.google.youtube ?? false;
  let state = account ? "Conectado" : "Configuração pendente";
  if (ready) {
    state = yt?.transcripts
      ? "Ativo com transcrição"
      : "Ativo (sem transcrição)";
  }
  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3">
        <ServiceTile brand="youtube" />
        <div className="min-w-0 flex-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            YouTube
            <Badge variant={ready || account ? "secondary" : "outline"}>
              {state}
            </Badge>
          </CardTitle>
          <CardDescription>
            Pesquisa vídeos de qualquer canal, detalhes, duração, playlists
            completas e comentários. Não precisa de login: usa a chave do
            servidor.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-muted-foreground text-sm">
        {ready && !yt?.transcripts ? (
          <p>
            Para a <b>transcrição completa</b>, crie uma chave em{" "}
            <span className="text-foreground">
              aistudio.google.com → Get API key
            </span>{" "}
            e adicione <code>GEMINI_API_KEY</code> no Vercel.
          </p>
        ) : null}
        {ready ? null : (
          <p>
            Adicione <code>YOUTUBE_API_KEY</code> (YouTube Data API v3) no
            Vercel e faça um novo deploy.
          </p>
        )}
        <p>
          {status?.google.youtube
            ? `Conta do YouTube conectada (${status.google.email ?? "Google"}): playlists privadas, inscrições e curtidos liberados.`
            : "Opcional: conecte a sua conta pelo login do Google para ver suas playlists privadas, inscrições e vídeos curtidos."}
        </p>
        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          {ready && !status?.google.youtube && status?.google.available ? (
            <Button
              nativeButton={false}
              render={<a href={googleStartUrl(`${BASE_PATH}/youtube/`)} />}
              size="sm"
            >
              Conectar conta do YouTube
            </Button>
          ) : null}
          <Button
            disabled={!ready}
            nativeButton={false}
            render={<a href={`${BASE_PATH}/youtube/`} />}
            size="sm"
            variant="outline"
          >
            Abrir YouTube
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function WhatsappCard({ status }: { status: ConnectorsStatus | null }) {
  const wa = status?.whatsapp;
  const ready = wa?.available ?? false;
  let state = "Configuração pendente";
  if (ready) {
    state = wa?.unlocked ? "Liberado neste aparelho" : "Configurado";
  }
  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3">
        <ServiceTile brand="whatsapp" />
        <div className="min-w-0 flex-1">
          <CardTitle className="flex flex-wrap items-center gap-2">
            WhatsApp
            <Badge variant={ready ? "secondary" : "outline"}>{state}</Badge>
          </CardTitle>
          <CardDescription>
            Seu WhatsApp como aparelho conectado (whatsapp-web.js), rodando num
            servidor gratuito (Render). Leia e responda conversas no app; o
            assistente pode ler e resumir (não envia nada sozinho).
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-muted-foreground text-sm">
        {ready ? null : (
          <p>
            Falta configurar o servidor gratuito no Render (Docker com{" "}
            <code>services/whatsapp-bridge</code>) e adicionar{" "}
            <code>WHATSAPP_BRIDGE_URL</code>,{" "}
            <code>WHATSAPP_BRIDGE_SECRET</code> e{" "}
            <code>WHATSAPP_ACCESS_CODE</code> no Vercel.
          </p>
        )}
        <p>
          Não é oficial: o WhatsApp pode restringir contas que automatizam
          mensagens. Aqui só é enviado o que você digita.
        </p>
        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          <Button
            disabled={!ready}
            nativeButton={false}
            render={<a href={`${BASE_PATH}/whatsapp/`} />}
            size="sm"
          >
            Abrir WhatsApp
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

type Filter = "all" | "on" | "off";

/** Status of a connector for the card's pill. */
interface Pill {
  tone: "on" | "partial" | "off" | "loading";
  text: string;
}

const AI_KEY_OF = { claude: "anthropic", chatgpt: "openai", grok: "xai" } as const;

function pillOf(id: ConnectorId, s: ConnectorsStatus | null): Pill | null {
  if (!s) {
    return { tone: "loading", text: "Verificando…" };
  }
  switch (id) {
    case "notion":
      return s.notion.connected
        ? { tone: "on", text: "Conectado" }
        : { tone: "off", text: "Não conectado" };
    case "github":
      return s.github?.connected
        ? { tone: "on", text: `@${s.github.login}` }
        : { tone: "off", text: "Não conectado" };
    case "google":
      if (s.google.connected) {
        return s.google.full
          ? { tone: "on", text: "Conectado" }
          : { tone: "partial", text: "Reconectar" };
      }
      return s.google.available
        ? { tone: "off", text: "Não conectado" }
        : { tone: "off", text: "Configuração pendente" };
    case "youtube":
      if (s.youtube?.available) {
        return { tone: "on", text: s.youtube.transcripts ? "Ativo + transcrição" : "Ativo" };
      }
      return s.google.youtube
        ? { tone: "partial", text: "Conta conectada" }
        : { tone: "off", text: "Configuração pendente" };
    case "whatsapp":
      if (!s.whatsapp?.available) {
        return { tone: "off", text: "Configuração pendente" };
      }
      return s.whatsapp.unlocked
        ? { tone: "on", text: "Liberado aqui" }
        : { tone: "partial", text: "Configurado" };
    case "claude":
    case "chatgpt":
    case "grok": {
      const key = s.aiKeys?.[AI_KEY_OF[id]];
      if (key === undefined) {
        return { tone: "off", text: s.whatsapp?.unlocked ? "Sem chave" : "Entre no painel" };
      }
      return key ? { tone: "on", text: "Chave salva" } : { tone: "off", text: "Sem chave" };
    }
    default:
      // Telegram and MetaTrader read Convex: their own pills below
      return null;
  }
}

function StatusPill({ pill }: { pill: Pill }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium text-[11px]",
        pill.tone === "on" && "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
        pill.tone === "partial" && "bg-amber-500/15 text-amber-700 dark:text-amber-400",
        (pill.tone === "off" || pill.tone === "loading") && "bg-foreground/[0.06] text-muted-foreground"
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          pill.tone === "on" && "bg-emerald-500",
          pill.tone === "partial" && "bg-amber-500",
          pill.tone === "off" && "bg-muted-foreground/50",
          pill.tone === "loading" && "animate-pulse bg-muted-foreground/50"
        )}
      />
      {pill.text}
    </span>
  );
}

function TelegramPillLive({ onTone }: { onTone: (on: boolean) => void }) {
  const st = useTelegramStatus();
  const on = Boolean(st?.connected);
  useEffect(() => onTone(on), [on, onTone]);
  if (st === undefined) {
    return <StatusPill pill={{ tone: "loading", text: "Verificando…" }} />;
  }
  if (st === null) {
    return <StatusPill pill={{ tone: "off", text: "Painel bloqueado" }} />;
  }
  return <StatusPill pill={on ? { tone: "on", text: "Conectado" } : { tone: "off", text: "Não conectado" }} />;
}

function MtPillLive({ onTone }: { onTone: (on: boolean) => void }) {
  const st = useMtStatus();
  const on = Boolean(st?.configured);
  useEffect(() => onTone(on), [on, onTone]);
  if (st === undefined) {
    return <StatusPill pill={{ tone: "loading", text: "Verificando…" }} />;
  }
  if (st === null) {
    return <StatusPill pill={{ tone: "off", text: "Painel bloqueado" }} />;
  }
  return <StatusPill pill={on ? { tone: "on", text: "Configurado" } : { tone: "off", text: "Não configurado" }} />;
}

function ConvexPill({ id, onTone }: { id: ConnectorId; onTone: (on: boolean) => void }) {
  return (
    <TelegramProvider fallback={<StatusPill pill={{ tone: "off", text: "Sem banco central" }} />}>
      {id === "telegram" ? <TelegramPillLive onTone={onTone} /> : <MtPillLive onTone={onTone} />}
    </TelegramProvider>
  );
}

function Logos({ info, size = "md" }: { info: ConnectorInfo; size?: "md" | "lg" }) {
  return (
    <span className={cn("flex shrink-0", info.brands.length > 1 && "-space-x-3")}>
      {info.brands.map((b) => (
        <span
          className={cn(
            "rounded-[14px] ring-4 ring-card transition-transform",
            size === "lg" && "scale-110"
          )}
          key={b}
        >
          <ServiceTile brand={b} />
        </span>
      ))}
    </span>
  );
}

function ConnectorTile({
  info,
  pill,
  onOpen,
  onTone,
}: {
  info: ConnectorInfo;
  pill: Pill | null;
  onOpen: () => void;
  onTone: (on: boolean) => void;
}) {
  return (
    <button
      className="group relative flex flex-col gap-4 overflow-hidden rounded-2xl border bg-card p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.25)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onOpen}
      type="button"
    >
      <span className="pointer-events-none absolute -top-16 -right-16 size-40 rounded-full bg-foreground/[0.03] transition-transform duration-300 group-hover:scale-125" />
      <span className="flex items-start justify-between gap-3">
        <Logos info={info} />
        <span className="rounded-full border px-2 py-0.5 text-[10.5px] text-muted-foreground uppercase tracking-wide">
          {info.category}
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold text-base tracking-tight">{info.name}</span>
        <span className="line-clamp-2 text-muted-foreground text-sm">{info.tagline}</span>
      </span>
      <span className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
        {pill ? <StatusPill pill={pill} /> : <ConvexPill id={info.id} onTone={onTone} />}
        <span className="flex items-center gap-1 font-medium text-[12px] text-muted-foreground transition-colors group-hover:text-foreground">
          Instruções
          <Icon className="size-3.5 rotate-180 transition-transform group-hover:translate-x-0.5" name="IconChevronLeft" />
        </span>
      </span>
    </button>
  );
}

function CopyCode({ code }: { code: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="mt-2 flex items-start gap-2 rounded-lg border bg-background/60 py-1.5 pr-1.5 pl-3">
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-all py-0.5 font-mono text-[12px] text-foreground">{code}</code>
      <button
        aria-label="Copiar"
        className="shrink-0 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"
        onClick={() =>
          navigator.clipboard.writeText(code).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          })
        }
        type="button"
      >
        {done ? "Copiado ✓" : "Copiar"}
      </button>
    </span>
  );
}

function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="relative flex flex-col gap-5">
      <span className="absolute top-3 bottom-3 left-[13px] w-px bg-border" />
      {steps.map((s, i) => (
        <li className="relative flex gap-3.5" key={s.title}>
          <span className="z-10 flex size-7 shrink-0 items-center justify-center rounded-full border bg-popover font-semibold text-[12px] tabular-nums">
            {i + 1}
          </span>
          <span className="min-w-0 flex-1 pt-0.5">
            <span className="block font-medium text-sm">{s.title}</span>
            <span className="mt-0.5 block text-muted-foreground text-sm leading-relaxed">{s.text}</span>
            {s.code ? <CopyCode code={s.code} /> : null}
            {s.link ? (
              <a
                className="mt-2 inline-flex items-center gap-1 font-medium text-[13px] underline-offset-4 hover:underline"
                href={s.link.href}
                rel="noopener"
                target="_blank"
              >
                {s.link.label}
                <Icon className="size-3.5" name="IconArrowUpRight" />
              </a>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Section({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="flex items-center gap-2 font-semibold text-[13px] text-muted-foreground uppercase tracking-wide">
        <Icon className="size-4" name={icon} />
        {title}
      </h3>
      {children}
    </section>
  );
}

function ConnectorSheet({
  info,
  pill,
  onClose,
  connect,
}: {
  info: ConnectorInfo | null;
  pill: Pill | null;
  onClose: () => void;
  connect: ReactNode;
}) {
  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open={info !== null}>
      <SheetContent className="chart-menu w-full gap-0 overflow-y-auto p-0 sm:max-w-xl" side="right">
        {info ? (
          <>
            <SheetHeader className="gap-4 border-b bg-foreground/[0.02] px-6 pt-7 pb-6">
              <span className="flex items-center gap-4">
                <Logos info={info} size="lg" />
                <span className="min-w-0">
                  <SheetTitle className="text-xl tracking-tight">{info.name}</SheetTitle>
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                    {pill ? <StatusPill pill={pill} /> : <ConvexPill id={info.id} onTone={() => undefined} />}
                    <span className="text-[12px] text-muted-foreground">⏱ {info.time}</span>
                  </span>
                </span>
              </span>
              <SheetDescription className="text-sm leading-relaxed">{info.about}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-8 px-6 py-6">
              <Section icon="IconSparklesSoft" title="O que você pode fazer">
                <ul className="grid gap-2 sm:grid-cols-2">
                  {info.features.map((f) => (
                    <li className="flex items-start gap-2 rounded-xl border bg-card/60 px-3 py-2.5 text-sm" key={f}>
                      <Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" name="IconCheckmark1Small" />
                      {f}
                    </li>
                  ))}
                </ul>
              </Section>
              <Section icon="IconListBullets" title="Como conectar">
                <Steps steps={info.steps} />
              </Section>
              <Section icon="IconChainLink1" title="Conexão">
                <div className="[&_[data-slot=card-header]]:hidden [&_[data-slot=card]]:gap-0 [&_[data-slot=card]]:rounded-2xl [&_[data-slot=card]]:py-4 [&_[data-slot=card-content]>ul]:hidden">
                  {connect}
                </div>
              </Section>
              <Section icon="IconShieldCheck" title="Privacidade e segurança">
                <ul className="flex flex-col gap-2 text-muted-foreground text-sm">
                  {info.privacy.map((p) => (
                    <li className="flex items-start gap-2" key={p}>
                      <span className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/60" />
                      {p}
                    </li>
                  ))}
                </ul>
              </Section>
              {info.open ? (
                <Button className="self-start" nativeButton={false} render={<a href={info.open.href} />} variant="outline">
                  {info.open.label}
                  <Icon className="size-4 rotate-180" name="IconChevronLeft" />
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function ConnectorsPage() {
  const {
    status,
    disconnectNotion,
    disconnectGoogle,
    connectGithub,
    disconnectGithub,
  } = useConnectors();
  const banner = useRedirectBanner();
  const [openId, setOpenId] = useState<ConnectorId | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  // Telegram / MetaTrader report their state from their own Convex pills
  const [convexOn, setConvexOn] = useState<Record<string, boolean>>({});
  const tone = useCallback(
    (id: ConnectorId) => (on: boolean) =>
      setConvexOn((m) => (m[id] === on ? m : { ...m, [id]: on })),
    []
  );
  const tones = useMemo(
    () => ({ telegram: tone("telegram"), metatrader: tone("metatrader") }),
    [tone]
  );
  const toneOf = (id: ConnectorId) =>
    id === "telegram" || id === "metatrader" ? tones[id] : () => undefined;

  const isOn = (id: ConnectorId) => {
    const p = pillOf(id, status);
    return p ? p.tone === "on" || p.tone === "partial" : Boolean(convexOn[id]);
  };
  const onCount = CONNECTORS.filter((c) => isOn(c.id)).length;
  const q = query.trim().toLowerCase();
  const shown = CONNECTORS.filter(
    (c) =>
      (!q || `${c.name} ${c.category} ${c.tagline} ${c.features.join(" ")}`.toLowerCase().includes(q)) &&
      (filter === "all" || (filter === "on") === isOn(c.id))
  );
  const info = CONNECTORS.find((c) => c.id === openId) ?? null;

  const connect: Record<ConnectorId, ReactNode> = {
    notion: <NotionCard onDisconnect={disconnectNotion} status={status} />,
    github: <GithubCard onConnect={connectGithub} onDisconnect={disconnectGithub} status={status} />,
    google: <GoogleCard onDisconnect={disconnectGoogle} status={status} />,
    youtube: <YoutubeCard status={status} />,
    whatsapp: <WhatsappCard status={status} />,
    telegram: <TelegramCard />,
    metatrader: <MetatraderCard />,
    claude: <AiProvidersCard only="anthropic" />,
    chatgpt: <AiProvidersCard only="openai" />,
    grok: <AiProvidersCard only="xai" />,
  };

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="relative overflow-hidden rounded-3xl border bg-card px-6 py-7 md:px-8">
        <div className="pointer-events-none absolute -top-24 right-0 flex opacity-[0.07] blur-[1px] md:-top-10">
          {(["notion", "github", "gmail", "telegram", "metatrader"] as const).map((b, i) => (
            <span className="-ml-6" key={b} style={{ transform: `rotate(${(i - 2) * 8}deg) translateY(${Math.abs(i - 2) * 14}px)` }}>
              <ServiceTile brand={b} />
            </span>
          ))}
        </div>
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="font-semibold text-2xl tracking-tight">Conectores</h2>
            <p className="mt-1 text-muted-foreground text-sm">
              Conecte suas ferramentas para o Assistente IA usar documentos e dados reais. Clique num
              card para ver o passo a passo.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="font-semibold text-2xl tabular-nums leading-none">
                {onCount}
                <span className="text-muted-foreground text-base">/{CONNECTORS.length}</span>
              </div>
              <div className="text-[11px] text-muted-foreground">ativos</div>
            </div>
            <Button nativeButton={false} render={<a href={`${BASE_PATH}/ia/`} />} size="sm">
              <Icon className="size-4" name="IconSparklesSoft" />
              Abrir assistente
            </Button>
          </div>
        </div>
        <div className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]">
          <div
            className="h-full rounded-full bg-foreground/70 transition-[width] duration-500"
            style={{ width: `${(onCount / CONNECTORS.length) * 100}%` }}
          />
        </div>
      </div>

      {banner ? (
        <div
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-3 text-sm",
            banner.tone === "error" && "border-destructive/40 bg-destructive/5 text-destructive"
          )}
          role="status"
        >
          <Icon className="size-4 shrink-0" name={banner.tone === "ok" ? "IconCircleCheck" : "IconWarningSign"} />
          {banner.text}
        </div>
      ) : null}
      {status?.available && !status.configured ? (
        <Hint>
          Para ativar os conectores, adicione a variável <code className="rounded bg-muted px-1">CONNECTORS_SECRET</code> no
          Vercel (Settings → Environment Variables) e faça um novo deploy.
        </Hint>
      ) : null}
      {status?.available && !status.ai ? (
        <Hint>
          O assistente está em modo demonstração: adicione <code className="rounded bg-muted px-1">ANTHROPIC_API_KEY</code> no
          Vercel para o Claude usar os conectores de verdade.
        </Hint>
      ) : null}
      {status && !status.available ? (
        <Hint>Esta versão estática (GitHub Pages) não tem servidor. Use a versão do Vercel para usar os conectores.</Hint>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-9 min-w-56 flex-1 items-center gap-2 rounded-xl border bg-card px-3 focus-within:ring-2 focus-within:ring-ring sm:max-w-xs">
          <Icon className="size-4 text-muted-foreground" name="IconMagnifyingGlass" />
          <input
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar conector…"
            value={query}
          />
        </label>
        <div className="flex gap-1 rounded-xl border bg-card p-1">
          {(
            [
              ["all", "Todos"],
              ["on", "Ativos"],
              ["off", "Disponíveis"],
            ] as const
          ).map(([id, label]) => (
            <button
              aria-pressed={filter === id}
              className={cn(
                "rounded-lg px-3 py-1 text-[13px] transition-colors",
                filter === id ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
              )}
              key={id}
              onClick={() => setFilter(id)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground text-sm">Nenhum conector encontrado.</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4">
          {shown.map((c) => (
            <ConnectorTile
              info={c}
              key={c.id}
              onOpen={() => setOpenId(c.id)}
              onTone={toneOf(c.id)}
              pill={pillOf(c.id, status)}
            />
          ))}
        </div>
      )}

      <ConnectorSheet
        connect={info ? connect[info.id] : null}
        info={info}
        onClose={() => setOpenId(null)}
        pill={info ? pillOf(info.id, status) : null}
      />
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border bg-card px-4 py-3 text-muted-foreground text-sm">{children}</div>;
}