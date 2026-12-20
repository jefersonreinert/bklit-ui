"use client";

import { useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/use-connectors";

/**
 * Desktop app: Google's login runs in the system browser (Google refuses
 * embedded browsers). The app opens this page with ?google_handoff=<code>;
 * we wait here until the login finishes there, then claim the connection.
 */

const PARAM = "google_handoff";
const POLL_MS = 2000;
const GIVE_UP_MS = 10 * 60 * 1000;

export function GoogleHandoff() {
  const [code, setCode] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const c = params.get(PARAM);
    if (!(c && /^[a-f0-9]{32,64}$/.test(c))) {
      return;
    }
    params.delete(PARAM);
    const rest = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    setCode(c);
  }, []);

  useEffect(() => {
    if (!code) {
      return;
    }
    const started = Date.now();
    let stop = false;
    const tick = async () => {
      if (stop) {
        return;
      }
      if (Date.now() - started > GIVE_UP_MS) {
        setFailed(true);
        return;
      }
      const res: { ok?: boolean; pending?: boolean } = await fetch(`${BASE_PATH}/api/connectors/google/claim/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      })
        .then((r) => r.json() as Promise<{ ok?: boolean; pending?: boolean }>)
        .catch(() => ({ pending: true }));
      if (res.ok) {
        window.location.replace(`${window.location.pathname}?connected=google`);
        return;
      }
      setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      stop = true;
    };
  }, [code]);

  if (!code) {
    return null;
  }
  return (
    <div
      className="chart-menu fixed right-4 bottom-4 z-50 flex max-w-sm items-start gap-3 rounded-2xl border bg-popover p-4 text-popover-foreground text-sm shadow-xl"
      role="status"
    >
      {failed ? null : (
        <span className="mt-1 size-2.5 shrink-0 animate-pulse rounded-full bg-amber-500" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{failed ? "O login do Google não terminou" : "Entre com o Google no navegador"}</p>
        <p className="mt-0.5 text-muted-foreground">
          {failed
            ? "Passaram 10 minutos. Clique em Conectar com Google de novo."
            : "Abrimos o login no seu navegador (o Google não permite entrar dentro do app). Quando terminar, a conexão aparece aqui sozinha."}
        </p>
      </div>
      <button
        className="rounded-md px-2 py-1 text-muted-foreground text-xs hover:bg-foreground/[0.06] hover:text-foreground"
        onClick={() => setCode(null)}
        type="button"
      >
        {failed ? "Fechar" : "Cancelar"}
      </button>
    </div>
  );
}
