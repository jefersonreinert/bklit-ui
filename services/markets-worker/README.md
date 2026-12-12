# Casa Brasa markets Worker

Small Cloudflare Worker that answers the symbol overview's Yahoo Finance
calls (`/history`, `/summary`, `/news` — the symbol's Yahoo headlines only) and the watchlist /
Explore prices (`/quotes`, `/spark`) the big chart's candles
(`/candles`), symbol search (`/search`) and the economic calendar
(`/calendar`) so they don't wait for the dashboard
Worker's cold start (1–2 s). Same code as the dashboard routes:
`apps/dashboard/lib/markets/yahoo-api.ts`.

- Deploy: `deploy-cloudflare.yml` runs `wrangler deploy` here before the
  dashboard build. The dashboard is built with
  `NEXT_PUBLIC_MARKETS_API=https://casa-brasa-markets.casabrasa.workers.dev`.
- The app falls back to its own `/api/markets/*` routes if this Worker
  doesn't answer.
- CORS: `*.casabrasa.workers.dev` and localhost; more origins in the
  `ALLOWED_ORIGINS` variable (comma-separated).
- Local: `cd apps/dashboard && npx wrangler dev -c ../../services/markets-worker/wrangler.jsonc`
