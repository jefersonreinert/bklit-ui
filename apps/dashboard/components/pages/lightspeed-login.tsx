"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { sendPos, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";

/**
 * Dashboard: when a bar's saved Lightspeed login is about to run out (or
 * did), a warning with "Renovar login". The VPS login agent opens the
 * Lightspeed login (e-mail and password already typed) on a temporary
 * remote screen and sends the link here; that screen shows live inside
 * this card, where the person ticks "Verify you are human" and taps
 * Log in. Nothing else to do.
 */

const DAY = 86_400_000;

/**
 * The remote screen's noVNC page, set to connect by itself and fit the
 * frame. The screen password goes in the #fragment, so it never reaches
 * a server or a log; noVNC reads it from there.
 */
function screenUrl(url: string, password: string | null): string {
  const opts = new URLSearchParams({
    autoconnect: "1",
    resize: "scale",
    reconnect: "1",
    show_dot: "1",
  });
  if (password) {
    opts.set("password", password);
  }
  return `${url}#${opts.toString()}`;
}
/** Warn this many days before the login runs out. */
const WARN_DAYS = 4;
/** No good sync for this long (it runs every 5 minutes) = stopped. */
const STALE_MS = 30 * 60_000;

/** "45 minutos", "3 horas", "2 dias". */
function since(at: number): string {
  const min = Math.floor((Date.now() - at) / 60_000);
  if (min < 120) {
    return `${min} minutos`;
  }
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} horas` : `${Math.floor(h / 24)} dias`;
}

type LoginState = {
  status: "requested" | "opening" | "open" | "done" | "failed" | "closed";
  requestedAt: number;
  finishedAt: number | null;
  error: string | null;
  url: string | null;
  screenPassword: string | null;
} | null;

export function LightspeedLogin({
  company,
  barName,
  needsLogin,
  lastOk,
  sessionExpiresAt,
}: {
  company: string;
  barName: string;
  needsLogin: boolean;
  /** Last good sync. */
  lastOk: number | null;
  sessionExpiresAt: number | null;
}) {
  const login = usePosQuery(api.lsbackoffice.loginState, { company }) as
    | LoginState
    | undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Looks at the clock every minute: a stopped sync sends no news
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const stopped =
    !needsLogin && lastOk !== null && Date.now() - lastOk > STALE_MS;

  const daysLeft = sessionExpiresAt
    ? Math.max(0, Math.floor((sessionExpiresAt - Date.now()) / DAY))
    : null;
  const active =
    login && ["requested", "opening", "open"].includes(login.status);
  const recentlyDone =
    login?.status === "done" &&
    login.finishedAt &&
    Date.now() - login.finishedAt < 10 * 60_000;
  const warn =
    needsLogin ||
    stopped ||
    (daysLeft !== null && daysLeft <= WARN_DAYS);
  if (!(warn || active || recentlyDone)) {
    return null;
  }

  const request = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendPos(api.lsbackoffice.requestLogin, { company });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-2xl border p-4 text-sm",
        needsLogin
          ? "border-destructive/40 bg-destructive/5"
          : "border-amber-500/40 bg-amber-500/5"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-medium">
            {needsLogin
              ? `O login da Lightspeed do ${barName} expirou`
              : stopped && lastOk
                ? `${barName} está sem sincronizar com a Lightspeed há ${since(lastOk)}`
              : recentlyDone && !warn
                ? `Login da Lightspeed do ${barName} renovado`
                : daysLeft === 0
                  ? `O login da Lightspeed do ${barName} vence hoje`
                  : `O login da Lightspeed do ${barName} vence em ${daysLeft} ${daysLeft === 1 ? "dia" : "dias"}`}
          </p>
          <p className="text-muted-foreground">
            {needsLogin
              ? "Os números deste bar pararam de atualizar. Renove o login para voltar a sincronizar."
              : stopped
                ? "O app tenta de novo sozinho a cada 5 minutos. Se não voltar, renove o login."
              : recentlyDone && !warn
                ? "Tudo certo: a sincronização continua normalmente."
                : "Renove agora para os números continuarem atualizando sem parar."}
          </p>
        </div>
        {active ? null : (
          <Button
            disabled={busy}
            onClick={() => void request()}
            size="sm"
            variant={needsLogin ? "default" : "outline"}
          >
            {busy ? "Pedindo…" : "Renovar login"}
          </Button>
        )}
      </div>

      {login?.status === "requested" || login?.status === "opening" ? (
        <p className="text-muted-foreground">
          Preparando a tela de login… (até 1 minuto)
        </p>
      ) : null}

      {login?.status === "open" && !login.url ? (
        <div className="flex flex-col gap-1">
          <p>
            A janela de login do {barName} está aberta no PC, com o
            e-mail e a senha preenchidos. Nela, marque{" "}
            <b>Verify you are human</b> e clique em <b>Log in</b>.
          </p>
          <p className="font-medium">
            Depois de entrar, não feche a janela: só minimize.
          </p>
        </div>
      ) : null}

      {login?.status === "open" && login.url ? (
        <div className="flex flex-col gap-3">
          <p>
            O e-mail e a senha já estão preenchidos: na tela abaixo, marque{" "}
            <b>Verify you are human</b> e toque em <b>Log in</b>.
          </p>
          <iframe
            allow="clipboard-read; clipboard-write"
            className="aspect-[9/13] w-full max-w-md self-center rounded-xl border bg-black"
            referrerPolicy="no-referrer"
            src={screenUrl(login.url, login.screenPassword)}
            title={`Login da Lightspeed do ${barName}`}
          />
          <p className="text-muted-foreground text-xs">
            A tela fecha sozinha quando o login entra (ou em 20 minutos). Se
            ela não aparecer,{" "}
            <a
              className="underline underline-offset-2"
              href={screenUrl(login.url, login.screenPassword)}
              rel="noopener noreferrer"
              target="_blank"
            >
              abra em outra aba
            </a>
            .
          </p>
        </div>
      ) : null}

      {warn &&
      login?.status === "closed" &&
      login.finishedAt &&
      Date.now() - login.finishedAt < 30 * 60_000 ? (
        <p className="text-destructive">
          A janela de login foi fechada antes do login entrar. Clique em
          Renovar login de novo e não feche a janela.
        </p>
      ) : null}

      {login?.status === "failed" ? (
        <p className="text-destructive">
          Não deu para abrir a tela de login: {login.error ?? "erro"}. Tente de
          novo.
        </p>
      ) : null}
      {error ? <p className="text-destructive">{error}</p> : null}
    </div>
  );
}
