"use client";

import { useState } from "react";

const CHUNK_ERROR = /ChunkLoadError|Loading chunk|dynamically imported module/i;

/**
 * Shown instead of "This page couldn't load": the real error (so it can be
 * sent to the developer in a screenshot), reload, and a reset of the
 * trading screen's saved state (a bad saved value can break a page).
 */
export function ErrorScreen({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const chunk = CHUNK_ERROR.test(`${error.name} ${error.message}`);
  const text = `${error.name}: ${error.message}\n${(error.stack ?? "")
    .split("\n")
    .slice(1, 6)
    .join("\n")}${error.digest ? `\ndigest ${error.digest}` : ""}\n${
    typeof location === "undefined" ? "" : location.pathname
  }`;
  return (
    <div className="flex min-h-dvh flex-col justify-center gap-4 bg-background p-6 pt-[calc(env(safe-area-inset-top)+1.5rem)] text-foreground">
      <h1 className="font-semibold text-2xl">
        {chunk ? "O app foi atualizado" : "Algo deu errado nesta tela"}
      </h1>
      <p className="text-muted-foreground text-sm">
        {chunk
          ? "Recarregue para abrir a versão nova."
          : "Recarregue. Se continuar, mande um print desta tela."}
      </p>
      {chunk ? null : (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 font-mono text-[11px] leading-snug">
          {text}
        </pre>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className="rounded-md bg-foreground px-4 py-2 font-medium text-background text-sm"
          onClick={() => location.reload()}
          type="button"
        >
          Recarregar
        </button>
        {reset ? (
          <button
            className="rounded-md border px-4 py-2 font-medium text-sm"
            onClick={reset}
            type="button"
          >
            Tentar de novo
          </button>
        ) : null}
        {chunk ? null : (
          <button
            className="rounded-md border px-4 py-2 font-medium text-sm"
            onClick={() => {
              navigator.clipboard?.writeText(text).then(
                () => setCopied(true),
                () => undefined
              );
            }}
            type="button"
          >
            {copied ? "Copiado" : "Copiar erro"}
          </button>
        )}
      </div>
    </div>
  );
}
