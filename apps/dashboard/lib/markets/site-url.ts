/**
 * HTTP actions URL: NEXT_PUBLIC_CONVEX_SITE_URL (self-hosted) or, on Convex
 * Cloud, https://x.convex.cloud → https://x.convex.site.
 */
const TRAILING_SLASH = /\/$/;

/**
 * The MT5 relay (services/mt5-relay: live ticks WebSocket, broker catalog).
 * NEXT_PUBLIC_MT5_RELAY_URL when the relay lives apart from Convex (e.g.
 * Convex on this PC, relay on the VPS); otherwise `${siteUrl()}/mt5`.
 */
export function relayUrl() {
  const relay = process.env.NEXT_PUBLIC_MT5_RELAY_URL;
  return relay ? relay.replace(TRAILING_SLASH, "") : `${siteUrl()}/mt5`;
}

export function siteUrl() {
  const site = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
  if (site) {
    return site.replace(TRAILING_SLASH, "");
  }
  const url = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";
  return url
    .replace(".convex.cloud", ".convex.site")
    .replace(TRAILING_SLASH, "");
}
