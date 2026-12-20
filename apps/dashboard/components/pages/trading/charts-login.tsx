"use client";

import { Eye, EyeOff, LogOut } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { ShaderBackground } from "@/components/ui/mesh-drift-shader";
import { Spinner } from "@/components/ui/spinner";
import { RESTAURANT_NAME } from "@/lib/data";
import { usePreferences } from "@/lib/preferences";
import { cn } from "@/lib/utils";

/**
 * Login of the Gráficos tab: the mesh-drift shader on the left half of the
 * screen, the form on the right. The user and password are checked on the
 * server (/api/chart-login, CHART_LOGIN_USER / CHART_LOGIN_PASSWORD).
 *
 * "Entrar automaticamente" keeps the user and a token (never the password)
 * in localStorage: the fields come back filled and the tab opens by itself
 * until "Sair". Without it the login lasts until the window closes.
 */

const API = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/chart-login`;
const SAVED = "cb:charts-login:v1";
const SESSION = "cb:charts-session:v1";
const LOGOUT = "cb:charts-logout";
/** Same frame as the Gráficos page: edge to edge, full height. */
const FRAME =
  "flex overflow-hidden max-md:fixed max-md:inset-0 max-md:z-30 max-md:bg-background max-md:pt-[env(safe-area-inset-top)] md:-m-6 md:mb-[calc(-1.5rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-var(--header-h))]";
/** Stands for the remembered password in the field (the token is sent). */
const REMEMBERED = "⁣remembered⁣";

interface Saved {
  user: string;
  token: string;
  auto: boolean;
}

function readSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVED) ?? "null") as Saved | null;
    return s?.user && s.token ? s : null;
  } catch {
    return null;
  }
}

async function login(body: Record<string, string>) {
  const res = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  }).catch(() => null);
  if (!res) {
    return { error: "Sem conexão com o servidor." } as const;
  }
  if (res.status === 503) {
    return {
      error:
        "Login não configurado no servidor (CHART_LOGIN_USER e CHART_LOGIN_PASSWORD).",
    } as const;
  }
  if (!res.ok) {
    return { error: "Usuário ou senha incorretos." } as const;
  }
  const data = (await res.json()) as { token: string };
  return { token: data.token } as const;
}

/** Ends the session and turns automatic login off (the fields stay filled). */
export function logoutCharts() {
  sessionStorage.removeItem(SESSION);
  const saved = readSaved();
  if (saved) {
    localStorage.setItem(SAVED, JSON.stringify({ ...saved, auto: false }));
  }
  window.dispatchEvent(new Event(LOGOUT));
}

export function ChartsLogoutButton({ className }: { className?: string }) {
  return (
    <button
      aria-label="Sair dos gráficos"
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md text-foreground/85 transition-colors hover:bg-foreground/10 hover:text-foreground",
        className
      )}
      onClick={logoutCharts}
      title="Sair"
      type="button"
    >
      <LogOut className="size-[17px]" strokeWidth={1.75} />
    </button>
  );
}

type State = "checking" | "out" | "in";

export function ChartsLogin({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    let alive = true;
    const onLogout = () => setState("out");
    window.addEventListener(LOGOUT, onLogout);
    (async () => {
      if (sessionStorage.getItem(SESSION)) {
        setState("in");
        return;
      }
      const saved = readSaved();
      if (saved?.auto) {
        const r = await login({ user: saved.user, token: saved.token });
        if (!alive) {
          return;
        }
        if ("token" in r) {
          sessionStorage.setItem(SESSION, "1");
          setState("in");
          return;
        }
      }
      if (alive) {
        setState("out");
      }
    })();
    return () => {
      alive = false;
      window.removeEventListener(LOGOUT, onLogout);
    };
  }, []);

  if (state === "in") {
    return <>{children}</>;
  }
  if (state === "checking") {
    return (
      <div className={cn(FRAME, "items-center justify-center")}>
        <Spinner />
      </div>
    );
  }
  return <LoginScreen onDone={() => setState("in")} />;
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" className="size-[18px]" viewBox="0 0 24 24">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09Z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.11A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.11V7.05H2.18A11 11 0 0 0 1 12c0 1.78.43 3.46 1.18 4.95l3.66-2.84Z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
        fill="#EA4335"
      />
    </svg>
  );
}

function GithubMark() {
  return (
    <svg
      aria-hidden="true"
      className="size-[18px]"
      fill="currentColor"
      viewBox="0 0 24 24"
    >
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.39-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

function LoginScreen({ onDone }: { onDone: () => void }) {
  const { appName } = usePreferences();
  const name = appName?.trim() || RESTAURANT_NAME;
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [auto, setAuto] = useState(true);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);

  // the remembered login fills the fields; else the server's user as a hint
  useEffect(() => {
    const s = readSaved();
    if (s) {
      setSaved(s);
      setUser(s.user);
      setPassword(REMEMBERED);
      setAuto(true);
      return;
    }
    fetch(API, { cache: "no-store" })
      .then((r) => r.json() as Promise<{ user?: string }>)
      .then((d) => setUser((u) => u || d.user || ""))
      .catch(() => undefined);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const remembered = password === REMEMBERED && saved?.user === user.trim();
    const r = await login(
      remembered && saved
        ? { user: user.trim(), token: saved.token }
        : { user: user.trim(), password }
    );
    setBusy(false);
    if ("error" in r) {
      setError(r.error ?? "Não foi possível entrar.");
      if (remembered) {
        // the password changed: ask for it again
        setPassword("");
      }
      return;
    }
    if (auto) {
      localStorage.setItem(
        SAVED,
        JSON.stringify({ user: user.trim(), token: r.token, auto: true })
      );
    } else {
      localStorage.removeItem(SAVED);
    }
    sessionStorage.setItem(SESSION, "1");
    onDone();
  };

  const provider = (label: string) =>
    setNote(
      `O login com ${label} ainda não está configurado neste app: falta registrar o app no ${label} (ID e segredo do OAuth). Use usuário e senha por enquanto.`
    );

  const field =
    "h-11 w-full rounded-lg border bg-background px-3.5 text-[14px] outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-foreground/40 focus:ring-2 focus:ring-foreground/10";

  return (
    <div className={FRAME}>
      {/* left half: the shader, with the app's name over it */}
      <div className="relative hidden flex-1 overflow-hidden md:block">
        <ShaderBackground className="absolute inset-0" />
        {/* soft shade at the top and bottom so the white text always reads */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.45),transparent_28%,transparent_55%,rgb(0_0_0/0.6))]"
        />
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-10 text-white">
          <span className="font-semibold text-[15px] tracking-tight drop-shadow">
            {name}
          </span>
          <div className="max-w-md drop-shadow">
            <p
              className="text-[40px] leading-[1.05] tracking-[-0.02em]"
              style={{ fontFamily: "ui-serif, Georgia, serif", fontWeight: 380 }}
            >
              Gráficos, mercados e o calendário num só lugar.
            </p>
            <p className="mt-4 text-[14px] opacity-80">
              Entre para abrir os gráficos, a lista de ativos e o Explorar.
            </p>
          </div>
        </div>
      </div>

      {/* right half: the form */}
      <div className="flex flex-1 items-center justify-center overflow-y-auto px-6 py-10">
        <form className="flex w-full max-w-[360px] flex-col gap-5" onSubmit={submit}>
          <div className="flex flex-col gap-1.5">
            <h1 className="font-semibold text-2xl tracking-tight">
              Entrar nos gráficos
            </h1>
            <p className="text-muted-foreground text-sm">
              Use sua conta para continuar.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              className="flex h-11 items-center justify-center gap-2 rounded-lg border bg-background font-medium text-[13.5px] transition-colors hover:bg-muted"
              onClick={() => provider("Google")}
              type="button"
            >
              <GoogleMark />
              Google
            </button>
            <button
              className="flex h-11 items-center justify-center gap-2 rounded-lg border bg-background font-medium text-[13.5px] transition-colors hover:bg-muted"
              onClick={() => provider("GitHub")}
              type="button"
            >
              <GithubMark />
              GitHub
            </button>
          </div>
          {note ? (
            <p className="-mt-2 text-muted-foreground text-xs leading-relaxed">
              {note}
            </p>
          ) : null}

          <div className="flex items-center gap-3 text-muted-foreground text-xs">
            <span className="h-px flex-1 bg-border" />
            ou com usuário
            <span className="h-px flex-1 bg-border" />
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-[13px]">Usuário</span>
            <input
              autoCapitalize="none"
              autoComplete="username"
              autoCorrect="off"
              className={field}
              name="username"
              onChange={(e) => setUser(e.target.value)}
              placeholder="seu usuário"
              required
              spellCheck={false}
              value={user}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="font-medium text-[13px]">Senha</span>
            <span className="relative">
              <input
                autoComplete="current-password"
                className={cn(field, "pr-11")}
                name="password"
                onChange={(e) =>
                  // typing over the remembered password starts a new one
                  setPassword(
                    password === REMEMBERED
                      ? e.target.value.replaceAll(REMEMBERED, "")
                      : e.target.value
                  )
                }
                placeholder="sua senha"
                required
                type={show && password !== REMEMBERED ? "text" : "password"}
                value={password}
              />
              <button
                aria-label={show ? "Esconder a senha" : "Mostrar a senha"}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                onClick={() => setShow((v) => !v)}
                type="button"
              >
                {show ? (
                  <EyeOff className="size-4" strokeWidth={1.75} />
                ) : (
                  <Eye className="size-4" strokeWidth={1.75} />
                )}
              </button>
            </span>
          </label>

          <label className="flex cursor-pointer items-center gap-2.5 text-[13.5px]">
            <input
              checked={auto}
              className="size-4 accent-foreground"
              onChange={(e) => setAuto(e.target.checked)}
              type="checkbox"
            />
            Entrar automaticamente
            <span className="text-muted-foreground text-xs">
              (lembrar neste aparelho)
            </span>
          </label>

          {error ? (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}

          <button
            className="flex h-11 items-center justify-center gap-2 rounded-lg bg-foreground font-semibold text-[14px] text-background transition-colors hover:bg-foreground/90 disabled:opacity-60"
            disabled={busy}
            type="submit"
          >
            {busy ? <Spinner className="size-4" /> : null}
            Entrar
          </button>
        </form>
      </div>
    </div>
  );
}
