# lightspeed-sync

Read-only mirror of the **Lightspeed K-Series Backoffice** reports
(`pos-admin.lsk.lightspeed.app`) into the Casa Brasa app → **Dashboard**.

The official K-Series API needs a developer client from Lightspeed
(see `convex/lightspeed.ts`, not connected yet). Until then this service
reads the same report endpoints the Backoffice pages use, every 5 minutes.

## Read-only guarantee

Every request that is not `GET`/`HEAD`/`OPTIONS` is **aborted** by the
browser (`ctx.route` in `sync.mjs`), so nothing can be created, changed or
deleted in Lightspeed. The run log prints how many were blocked (the
Backoffice's own analytics/feature-flag POSTs).

## Login (by a person)

The Lightspeed login has a Cloudflare "Verify you are human" check. It is
never automated. A person logs in once with `login.sh`; the session
(about 14 days, refreshed by use) is kept in the sync's browser profile.
When it ends, the Dashboard shows "Sessão da Lightspeed expirou" and the
sync posts `needsLogin`; run `login.sh` again.

## More bars

Each bar is one entry in `LSB_ACCOUNTS` (app company key, Lightspeed
business id `bid` and location id `blid`, seen in the Backoffice URLs).
A bar with its own Lightspeed login gets its own profile, e.g.
`/var/lib/lightspeed-sync/the-brew`; log in once with
`sudo login.sh /var/lib/lightspeed-sync/the-brew`. The Dashboard then shows
a bar picker and "Todos os bares" (side-by-side comparison).

## "Renovar login" (Dashboard)

The Lightspeed ID login lasts 14 days. The sync reports when it runs out
(lsbSync.sessionExpiresAt); 4 days before, the Dashboard shows a warning
with **Renovar login**. `login-agent.mjs` (service
`lightspeed-login-agent`) polls Convex for those requests, copies the
bar's profile without its Lightspeed cookies, opens the login there with
`login.sh` (e-mail and password typed from the bar's `secrets` file), and
posts the link + one-time screen password to the app. A person ticks the
human check; when the new login cookie appears, the copy replaces the
profile between sync runs and a sync starts. The sync never stops while
this happens (it skips a profile only while a browser holds it).

## What is read

| Backoffice endpoint (`/api/insights-service/…`) | App |
| --- | --- |
| `sales_summary` (day, hour) | daily history `lsbDays`, hourly today/yesterday |
| `sales/payment_methods` | payments by method |
| `sales/reductions` | comps, discounts, voids, refunds, losses by reason |
| `products/product_groups` | accounting groups |
| `sales/account_profiles` | order profiles |
| `sales/tax_types` | VAT by rate |
| `sales/shifts/detailed` | sales by shift |
| `items_by_day` | best sellers |
| `day_of_week_multi_location`, `time_of_day_multi_location` | by weekday / hour |
| `sales/shifts/detailed` + `server_group_ids`, `server_details` | sales per employee (Staff performance) |
| `/api/tempo/v1/metrics/overview` (today, yesterday) | table turn time, time between guests, delays, emptiest tables |

History arrives in batches (product days 30 per run, report days 15 per run) and each snapshot is posted in small parts, since a Convex mutation has about 1 s of work.

Periods: today (every run), week and month (15 min), year (30 min),
yesterday (1 h), daily history since last year and configuration (6 h).
Money is in cents.

## Install (VPS)

```sh
sudo mkdir -p /opt/lightspeed-sync /var/lib/lightspeed-sync && sudo chmod 700 /var/lib/lightspeed-sync
sudo cp sync.mjs login.sh /opt/lightspeed-sync/
# reuse the Wine Monitor sync's Playwright 1.48.2
sudo ln -sfn /opt/wine-monitor-sync/node_modules /opt/lightspeed-sync/node_modules
sudo tee /etc/lightspeed-sync.env >/dev/null <<'ENV'
LSB_POST_URL=https://<convex-site>/lightspeed-bo/sync
LSB_TOKEN=<secret, same as Convex env LSB_TOKEN>
# one entry per bar; bars on the same Lightspeed login share a profile
LSB_ACCOUNTS='[{"company":"vinomad","bid":"112355","blid":"1930252792102914","profile":"/var/lib/lightspeed-sync/profile"},{"company":"the-brew","bid":"13182","blid":"226473625518082","profile":"/var/lib/lightspeed-sync/the-brew"}]' 
ENV
sudo chmod 600 /etc/lightspeed-sync.env
sudo cp lightspeed-sync.service lightspeed-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo /opt/lightspeed-sync/login.sh      # a person logs in, then: login.sh stop
sudo systemctl enable --now lightspeed-sync.timer
```

Dry run (writes the snapshot, posts nothing):
`cd /opt/lightspeed-sync && sudo LSB_OUT=/tmp/snap.json LSB_FORCE=1 node sync.mjs`.
Log: `journalctl -u lightspeed-sync -n 20`.
