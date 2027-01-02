"use client";

import { getSession } from "@/lib/pos/store";

/** Runs one AI job (/api/flyers); the picture arrives through the database. */
export async function runAiJob(body: Record<string, unknown>) {
  const res = await fetch("/api/flyers", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-pos-session": getSession() ?? "",
    },
    body: JSON.stringify(body),
  });
  const out = (await res.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
  } | null;
  if (!out?.ok) {
    throw new Error(out?.error ?? "A IA falhou. Tente de novo.");
  }
}
