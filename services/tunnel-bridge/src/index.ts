/**
 * Fixed public address for the Convex backend that runs on the owner's PC.
 *
 * The PC exposes Convex through two Cloudflare quick tunnels (their
 * *.trycloudflare.com URLs change on every restart) and, each time they come
 * up, tells this Worker the new URLs (POST /__bridge, shared secret). The
 * Worker stores them in KV and forwards every request, WebSockets included:
 *   /api/*, /version, /instance_name → the Convex client/API port (3210)
 *   /mt5/*  → the MT5 relay (8790, prefix removed: live ticks WS, catalog)
 *   anything else (/ohlc/mt5, /journal/mt5, …) → the HTTP actions port (3211)
 */

interface Env {
  BRIDGE: KVNamespace;
  /** Shared with the PC's tunnel script (wrangler secret put BRIDGE_SECRET) */
  BRIDGE_SECRET: string;
}

interface Targets {
  api: string;
  site: string;
  relay?: string;
  at: number;
}

const KEY = "targets";
/** A Cloudflare quick tunnel, or the PC's fixed Tailscale Funnel address. */
const TUNNEL =
  /^https:\/\/([a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net(:(8443|10000))?)$/;

let cache: { at: number; value: Targets | null } | null = null;

async function targets(env: Env): Promise<Targets | null> {
  if (cache && Date.now() - cache.at < 5000) {
    return cache.value;
  }
  const value = await env.BRIDGE.get<Targets>(KEY, "json");
  cache = { at: Date.now(), value };
  return value;
}

function isApi(path: string) {
  return (
    path === "/api" ||
    path.startsWith("/api/") ||
    path === "/version" ||
    path === "/instance_name"
  );
}

function sameSecret(a: string, b: string) {
  if (!(a && b) || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function register(request: Request, env: Env) {
  const secret = request.headers.get("x-bridge-secret") ?? "";
  if (!sameSecret(secret, env.BRIDGE_SECRET ?? "")) {
    return new Response("forbidden", { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    api?: string;
    site?: string;
    relay?: string;
  } | null;
  const api = body?.api?.replace(/\/+$/, "") ?? "";
  const site = body?.site?.replace(/\/+$/, "") ?? "";
  const relay = body?.relay?.replace(/\/+$/, "") ?? "";
  if (!(TUNNEL.test(api) && TUNNEL.test(site)) || (relay && !TUNNEL.test(relay))) {
    return new Response("bad tunnel urls", { status: 400 });
  }
  const value: Targets = { api, site, ...(relay ? { relay } : {}), at: Date.now() };
  await env.BRIDGE.put(KEY, JSON.stringify(value));
  cache = { at: Date.now(), value };
  return Response.json({ ok: true });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/__bridge") {
      if (request.method === "POST") {
        return register(request, env);
      }
      const t = await targets(env);
      return Response.json({ online: !!t, relay: !!t?.relay, since: t?.at ?? null });
    }
    const t = await targets(env);
    if (!t) {
      return new Response("PC offline (no tunnel registered)", { status: 503 });
    }
    let base = isApi(url.pathname) ? t.api : t.site;
    let path = url.pathname;
    if (path === "/mt5" || path.startsWith("/mt5/")) {
      if (!t.relay) {
        return new Response("MT5 relay offline", { status: 503 });
      }
      base = t.relay;
      path = path.slice(4) || "/";
    }
    const target = new URL(path + url.search, base);
    const forwarded = new Request(target, request);
    try {
      return await fetch(forwarded);
    } catch {
      return new Response("PC offline", { status: 502 });
    }
  },
} satisfies ExportedHandler<Env>;
