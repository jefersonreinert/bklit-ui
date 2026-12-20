import type { AuthConfig } from "convex/server";

/**
 * The panel signs its own short-lived JWTs (ES256) after the access code is
 * entered; Convex checks them against the panel's public JWKS.
 *
 * A second issuer is optional: when Convex runs on the owner's PC, both the
 * desktop app (PANEL_AUTH_ISSUER, localhost) and the online app on Cloudflare
 * (PANEL_AUTH_ISSUER_2) use it, each with its own signing key.
 */
const panel = (issuer: string, jwks: string) =>
  ({
    type: "customJwt",
    applicationID: "casa-brasa",
    issuer,
    jwks,
    algorithm: "ES256",
  }) as const;

const second =
  process.env.PANEL_AUTH_ISSUER_2 && process.env.PANEL_AUTH_JWKS_URL_2
    ? [panel(process.env.PANEL_AUTH_ISSUER_2, process.env.PANEL_AUTH_JWKS_URL_2)]
    : [];

export default {
  providers: [
    panel(
      process.env.PANEL_AUTH_ISSUER as string,
      process.env.PANEL_AUTH_JWKS_URL as string
    ),
    ...second,
  ],
} satisfies AuthConfig;
