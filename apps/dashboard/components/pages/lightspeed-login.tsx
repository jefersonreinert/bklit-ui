"use client";

import { type MouseEvent, useState } from "react";
import { Input } from "@/components/ui/input";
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

      {login?.status === "open" && !login.url ? (
        <LiveWindow barName={barName} company={company} />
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

type Frame = { data: string; w: number; h: number; at: number } | null;

/**
 * The bar's Lightspeed login window on the PC, live (a picture a second),
 * in the Dashboard of the desktop app and the web app. A click on the
 * picture clicks the same spot in that window: the person ticks "Verify
 * you are human" and taps Log in here, from anywhere.
 */
function LiveWindow({ company, barName }: { company: string; barName: string }) {
  const frame = usePosQuery(api.lsbackoffice.loginFrame, { company }) as
    | Frame
    | undefined;
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const send = (input: {
    kind: "click" | "type" | "key";
    x?: number;
    y?: number;
    text?: string;
  }) => {
    setSent(input.kind === "click" ? "Clique enviado" : "Enviado");
    sendPos(api.lsbackoffice.loginInput, { company, ...input })
      .catch((e) => setSent((e as Error).message))
      .finally(() => setTimeout(() => setSent(null), 1500));
  };
  const click = (e: MouseEvent<HTMLImageElement>) => {
    if (!frame) {
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    send({
      kind: "click",
      x: Math.round(((e.clientX - r.left) / r.width) * frame.w),
      y: Math.round(((e.clientY - r.top) / r.height) * frame.h),
    });
  };
  return (
    <div className="flex flex-col gap-3">
      <p>
        A janela de login do {barName} abriu no PC com o e-mail e a senha já
        preenchidos. Na imagem abaixo, marque <b>Verify you are human</b> e
        toque em <b>Log in</b>.
      </p>
      {frame ? (
        // biome-ignore lint/a11y/useKeyWithClickEvents: remote screen; typing goes through the box below
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: a click here clicks the remote window
        <img
          alt={`Janela de login da Lightspeed do ${barName}`}
          className="w-full max-w-md cursor-pointer self-center rounded-xl border bg-white"
          height={frame.h}
          onClick={click}
          src={frame.data}
          width={frame.w}
        />
      ) : (
        <p className="text-muted-foreground">Carregando a tela…</p>
      )}
      <div className="flex flex-wrap items-center gap-2 self-center">
        <Input
          className="w-48"
          onChange={(e) => setText(e.target.value)}
          placeholder="Digitar no campo marcado"
          value={text}
        />
        <Button
          disabled={!text}
          onClick={() => {
            send({ kind: "type", text });
            setText("");
          }}
          size="sm"
          variant="outline"
        >
          Digitar
        </Button>
        <Button onClick={() => send({ kind: "key", text: "Backspace" })} size="sm" variant="outline">
          Apagar
        </Button>
        <Button onClick={() => send({ kind: "key", text: "Enter" })} size="sm" variant="outline">
          Enter
        </Button>
      </div>
      <p className="text-center text-muted-foreground text-xs">
        {sent ??
          "A imagem atualiza a cada segundo. Quando o login entrar, este aviso some sozinho."}
      </p>
    </div>
  );
}
