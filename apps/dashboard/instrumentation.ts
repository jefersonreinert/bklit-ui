/**
 * Runs once when the server starts. On the desktop app's local server,
 * AI keys saved in Conectores become ANTHROPIC_API_KEY / OPENAI_API_KEY /
 * XAI_API_KEY for the whole app (see applySavedKeysToEnv).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.VERCEL) {
    return;
  }
  const { applySavedKeysToEnv } = await import("@/lib/server/ai/service");
  // not awaited: the server must answer requests (e.g. Convex fetching the
  // JWKS) while this runs
  applySavedKeysToEnv().catch((err: unknown) => {
    console.warn("[ai] chaves salvas não carregadas:", err instanceof Error ? err.message : err);
  });
}
