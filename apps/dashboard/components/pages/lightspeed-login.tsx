"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { sendPos, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";

/**
 * Dashboard: when a bar's saved Lightspeed login is about to run out (or
 * did), a warning with "Renovar login". The VPS login agent opens the
 * Lightspeed login (e-mail and password already typed) on a temporary
 * remote screen and sends the link here; the person opens it, ticks
 * "Verify you are human" and taps Log in. Nothing else to do.
 */

const DAY = 86_400_000;
/** Warn this many days before the login runs out. */
const WARN_DAYS = 4;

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
  sessionExpiresAt,
}: {
  company: string;
  barName: string;
  needsLogin: boolean;
  sessionExpiresAt: number | null;
}) {
  const login = usePosQuery(api.lsbackoffice.loginState, { company }) as
    | LoginState
    | undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const daysLeft = sessionExpiresAt
    ? Math.max(0, Math.floor((sessionExpiresAt - Date.now()) / DAY))
    : null;
  const active =
    login && ["requested", "opening", "open"].includes(login.status);
  const recentlyDone =
    login?.status === "done" &&
    login.finishedAt &&
    Date.now() - login.finishedAt < 10 * 60_000;
  const warn = needsLogin || (daysLeft !== null && daysLeft <= WARN_DAYS);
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
              : recentlyDone && !warn
                ? `Login da Lightspeed do ${barName} renovado`
                : daysLeft === 0
                  ? `O login da Lightspeed do ${barName} vence hoje`
                  : `O login da Lightspeed do ${barName} vence em ${daysLeft} ${daysLeft === 1 ? "dia" : "dias"}`}
          </p>
          <p className="text-muted-foreground">
            {needsLogin
              ? "Os números deste bar pararam de atualizar. Renove o login para voltar a sincronizar."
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

      {login?.status === "open" && login.url ? (
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>
            Abra a tela de login:{" "}
            <a
              className="font-medium underline underline-offset-2"
              href={login.url}
              rel="noopener"
              target="_blank"
            >
              abrir tela
            </a>{" "}
            e toque em <b>Connect</b>.
          </li>
          <li>
            Senha da tela:{" "}
            <code
              className="rounded bg-muted px-1.5 py-0.5 font-mono"
              translate="no"
            >
              {login.screenPassword}
            </code>{" "}
            <button
              className="text-muted-foreground text-xs underline underline-offset-2"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(login.screenPassword ?? "")
                  .then(() => setCopied(true));
              }}
              type="button"
            >
              {copied ? "copiada" : "copiar"}
            </button>
          </li>
          <li>
            O e-mail e a senha já estão preenchidos: marque{" "}
            <b>Verify you are human</b> e toque em <b>Log in</b>.
          </li>
          <li className="text-muted-foreground">
            A tela fecha sozinha quando o login entra (ou em 20 minutos).
          </li>
        </ol>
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
