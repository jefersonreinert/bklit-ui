// Tableo â†’ Casa Brasa: READ-ONLY mirror of each bar's reservations.
//
// Opens the Tableo admin (app.tableo.com) with a saved browser session and
// reads the same JSON its pages use (Laravel + Inertia: a GET with the
// X-Inertia header returns the page props). Every request except GET is
// blocked, apart from the login form itself when the session ran out.
// Nothing is ever changed at Tableo. Posts the bookings of a moving window
// (1st of this month â€¦ +60 days), today's capacity, the monthly Booking Insights
// and, a month per run, the history, to the Convex HTTP route
// POST /tableo-bo/sync.
//
// Env (see /etc/tableo-sync.env):
//   TBS_POST_URL   https://<convex-site>/tableo-bo/sync
//   TBS_TOKEN      shared secret (Convex env LSB_TOKEN)
//   TBS_SECRETS    file with TABLEO_EMAIL / TABLEO_PASSWORD / TABLEO_TOTP
//                  (TABLEO_TOTP: the authenticator-app setup key, base32;
//                  the sync types the 6-digit code itself when Tableo asks)
//   TBS_PROFILE    browser profile (default /var/lib/tableo-sync/profile)
//   TBS_STATE      state file (default /var/lib/tableo-sync/state.json)
//   TBS_DRY=1      read and print, do not post

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(process.env.TBS_REQUIRE || "/opt/lightspeed-sync/package.json");
const { chromium } = require("playwright");

const BASE = "https://app.tableo.com";
/** Fallback when the venue registry cannot be read. */
const DEFAULT_RESTAURANTS = [
  { slug: "vinomad-malta", company: "vinomad" },
  { slug: "the-brew-grill-brewery", company: "the-brew" },
  { slug: "ribs-house-by-the-brew-naxxar-malta", company: "ribs-house" },
];
const PROFILE = process.env.TBS_PROFILE || "/var/lib/tableo-sync/profile";
const STATE = process.env.TBS_STATE || "/var/lib/tableo-sync/state.json";
const DRY = process.env.TBS_DRY === "1";
const AHEAD_DAYS = 60;
/** Oldest month the history backfill goes to. */
const HISTORY_FROM = "2023-01";
const HOUR = 3_600_000;

const log = (...a) => console.log(new Date().toISOString(), ...a);
const state = (() => {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return {};
  }
})();

/* --------------------------------- dates --------------------------------- */

const TZ = "Europe/Malta";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
/** "4 Dec 2026" â†’ "2026-12-04". */
function isoDay(s) {
  const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(String(s ?? "").trim());
  if (!(m && MONTHS[m[2]])) {
    return "";
  }
  return `${m[3]}-${String(MONTHS[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
const monthEnd = (month) => {
  const d = new Date(`${month}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};
const prevMonth = (month) => addDays(`${month}-01`, -1).slice(0, 7);

/* -------------------------------- browser -------------------------------- */

const secrets = Object.fromEntries(
  fs
    .readFileSync(process.env.TBS_SECRETS || "/root/.secrets/tableo.env", "utf8")
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(/=(.*)/s).slice(0, 2))
);
let loggingIn = false;
const LOGIN_POST =
  /^https:\/\/app\.tableo\.com\/(login|[\w/-]*(two-factor|2fa|otp)[\w/-]*)\/?(\?|$)/i;
const blocked = [];
const ctx = await chromium.launchPersistentContext(PROFILE, {
  headless: true,
  ...(process.env.ROBOT_BROWSER ? { executablePath: process.env.ROBOT_BROWSER } : {}),
  args: ["--no-sandbox"],
});
await ctx.route("**/*", (route) => {
  const r = route.request();
  if (["GET", "HEAD", "OPTIONS"].includes(r.method())) {
    return route.continue();
  }
  // The login form (and its 2FA code) is the only thing ever sent
  if (loggingIn && r.method() === "POST" && LOGIN_POST.test(r.url())) {
    return route.continue();
  }
  blocked.push(`${r.method()} ${r.url().slice(0, 80)}`);
  return route.abort();
});
const page = ctx.pages()[0] ?? (await ctx.newPage());

/** RFC 6238 code (SHA-1, 6 digits, 30 s) from the authenticator setup key. */
function totp(key, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of key.replace(/[\s=]/g, "").toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v < 0) {
      throw new Error("TABLEO_TOTP is not a valid setup key");
    }
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = crypto.createHmac("sha1", bytes).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const CODE_INPUT =
  'input[name=code], input[name=one_time_password], input[name=otp], input[autocomplete="one-time-code"]';
const onTwoFactor = () => /two-factor|2fa|otp/i.test(new URL(page.url()).pathname);

async function typeTwoFactorCode() {
  if (!secrets.TABLEO_TOTP) {
    throw new Error("Tableo asks for a 2FA code but TABLEO_TOTP is not in the secrets file");
  }
  // A code about to expire may be refused: wait for a fresh one
  const left = 30_000 - (Date.now() % 30_000);
  if (left < 4000) {
    await page.waitForTimeout(left + 500);
  }
  const input =
    (await page.$(CODE_INPUT)) ??
    (await page.$('input:not([type=hidden]):not([type=checkbox]):not([type=email]):not([type=password])'));
  if (!input) {
    throw new Error("Tableo 2FA page: no code field found");
  }
  await input.click();
  // keyboard: works for one field and for six one-digit boxes
  await page.keyboard.type(totp(secrets.TABLEO_TOTP), { delay: 40 });
  log("2FA code typed");
  await Promise.all([
    page
      .waitForURL((u) => !(u.pathname.startsWith("/login") || /two-factor|2fa|otp/i.test(u.pathname)), {
        timeout: 60_000,
      })
      .catch(() => undefined),
    page.keyboard.press("Enter"),
  ]);
}

async function ensureLogin() {
  await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  if (!(page.url().includes("/login") || onTwoFactor())) {
    return;
  }
  log("session ended: logging in again");
  loggingIn = true;
  try {
    if (!onTwoFactor()) {
      await page.fill("input[name=email]", secrets.TABLEO_EMAIL);
      await page.fill("input[name=password]", secrets.TABLEO_PASSWORD);
      await page.keyboard.press("Enter");
      // Either in, or Tableo asks for the 2FA code (own page or a field)
      for (let i = 0; i < 120; i++) {
        await page.waitForTimeout(500);
        const url = new URL(page.url());
        const out = !(url.pathname.startsWith("/login") || onTwoFactor());
        if (out || onTwoFactor() || (await page.$(CODE_INPUT).catch(() => null))) {
          break;
        }
      }
    }
    if (onTwoFactor() || (await page.$(CODE_INPUT))) {
      await typeTwoFactorCode();
    }
  } finally {
    loggingIn = false;
  }
  if (page.url().includes("/login") || onTwoFactor()) {
    throw new Error("Tableo login failed (2FA code refused or password changed?)");
  }
}

let version = "";
async function readVersion() {
  version = await page.evaluate(
    () => JSON.parse(document.querySelector('script[data-page="app"]')?.textContent ?? "{}").version ?? ""
  );
}

/** Props of an admin page (GET, Inertia JSON). */
async function props(path) {
  for (let i = 0; i < 3; i++) {
    const r = await page.evaluate(
      async ({ path, version }) => {
        const res = await fetch(path, {
          headers: {
            "X-Inertia": "true",
            "X-Inertia-Version": version,
            "X-Requested-With": "XMLHttpRequest",
            Accept: "text/html, application/xhtml+xml",
          },
        });
        const text = await res.text();
        return { status: res.status, text };
      },
      { path, version }
    );
    if (r.status === 409) {
      await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
      await readVersion();
      continue;
    }
    if (r.status !== 200) {
      throw new Error(`GET ${path.slice(0, 80)}: ${r.status}`);
    }
    const j = JSON.parse(r.text);
    return { component: j.component, props: j.props ?? {} };
  }
  throw new Error(`GET ${path.slice(0, 80)}: version changed`);
}

/* -------------------------------- reading -------------------------------- */

const BILLING = "settings/v2/Billing";

function channelOf(ref) {
  const head = String(ref ?? "").split("-")[0];
  return /^[A-Za-z]{4,}$/.test(head) ? head : "Tableo";
}

function booking(b) {
  return {
    id: Number(b.id),
    ref: String(b.reference ?? ""),
    day: isoDay(b.booked_for?.date),
    time: String(b.booked_for?.time ?? ""),
    covers: Number(b.covers) || 0,
    status: String(b.status?.value ?? ""),
    statusLabel: String(b.status?.label ?? ""),
    area: String(b.dining_area ?? ""),
    tables: (b.tables?.names ?? []).map(String).slice(0, 12),
    channel: channelOf(b.reference),
    guest: String(b.guest?.name ?? "").slice(0, 80),
    visits: Number(b.patron_history?.total) || 0,
    comment: String(b.comment ?? "").slice(0, 400),
    createdTs: (Number(b.created_ts) || 0) * 1000,
    waiting: Boolean(b.is_waiting_list),
    group: Boolean(b.is_group_request),
  };
}

/** Every booking for days from â€¦ to (all pages). */
async function bookings(slug, from, to) {
  const out = [];
  for (let p = 1; p <= 200; p++) {
    const q = new URLSearchParams({ date_from: from, date_to: to, page: String(p) });
    const r = await props(`/admin/restaurants/${slug}/bookings?${q}`);
    if (r.component === BILLING) {
      throw Object.assign(new Error("Tableo account blocked: overdue bills"), { billing: true });
    }
    // Any other page instead of the bookings list (2FA setup, profile, a
    // redesign) is an error, never "0 bookings": the app would wipe its copy
    if (!r.props.bookings) {
      const e2fa = r.props.enforcement;
      throw new Error(
        e2fa?.required && e2fa?.needsSetup
          ? `Tableo requires two-factor authentication (deadline ${e2fa.deadline ?? "?"}): set it up in Tableo â†’ Profile`
          : `Tableo showed "${r.component}" instead of the bookings list`
      );
    }
    const list = r.props.bookings ?? {};
    out.push(...(list.data ?? []).map(booking));
    if (!list.last_page || p >= list.last_page) {
      break;
    }
  }
  return out.filter((b) => b.day);
}

/** Booking Insights of one month (overview, channels, countriesâ€¦). */
async function insights(slug, month) {
  const q = new URLSearchParams({ date_from: `${month}-01`, date_to: monthEnd(month) });
  const r = await props(`/admin/restaurants/${slug}/reports/bookings-report?${q}`);
  const p = r.props;
  return {
    month,
    period: p.period ?? null,
    overview: p.overview ?? null,
    channels: p.channels ?? [],
    channelPerformance: p.channelPerformance?.rows ?? [],
    timeline: p.timeline ?? null,
    details: p.details ?? null,
  };
}

/** Today's seats and the Tableo headline KPIs (Day View). */
async function dayKpis(slug) {
  const r = await props(`/admin/restaurants/${slug}/bookings/day-view?date=${today}`);
  const k = r.props.kpis ?? {};
  const seats = Number(/of (\d+) seats/.exec(k.covers?.detail ?? "")?.[1]) || 0;
  return {
    day: today,
    seats,
    covers: Number(k.covers?.value) || 0,
    confirmed: Number(k.confirmed?.value) || 0,
    arrived: Number(k.arrived?.value) || 0,
    waitingList: Number(k.waiting_list?.value) || 0,
  };
}

/* ---------------------------------- run ---------------------------------- */

async function post(body) {
  if (DRY) {
    log("dry", body.company, `${body.bookings.length} bookings`, body.windowFrom, body.windowTo, JSON.stringify(body.kpis ?? null), body.insights.map((i) => `${i.month}=${i.period?.label}:${i.overview?.confirmedBookings?.value}`).join(","), body.error ?? "");
    return;
  }
  const res = await fetch(process.env.TBS_POST_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-lsb-token": process.env.TBS_TOKEN ?? "" },
    body: JSON.stringify(body),
  });
  log(body.company, "post", res.status, (await res.text()).slice(0, 200));
}

const t0 = Date.now();
let failed = false;
try {
  await ensureLogin();
  await readVersion();
} catch (e) {
  log("login", e.message);
  failed = true;
}
/** Bars to read: the app's venue registry (Tableo module on), else the default. */
async function restaurants() {
  try {
    const url = String(process.env.TBS_POST_URL ?? "").replace(/\/sync$/, "/venues");
    const res = await fetch(url, { headers: { "x-lsb-token": process.env.TBS_TOKEN ?? "" } });
    const j = await res.json();
    if (j?.ok && Array.isArray(j.restaurants)) {
      return j.restaurants;
    }
  } catch (e) {
    log("venues", e.message);
  }
  return DEFAULT_RESTAURANTS;
}

for (const r of failed ? [] : await restaurants()) {
  const k = (s) => `${r.slug}:${s}`;
  const body = { slug: r.slug, company: r.company, takenAt: t0, ok: true, bookings: [], insights: [], history: [] };
  try {
    // From the 1st of this month (yesterday on the 1st): the history
    // backfill covers the months before, so no day is left out
    const first = `${today.slice(0, 7)}-01`;
    body.windowFrom = first < addDays(today, -1) ? first : addDays(today, -1);
    body.windowTo = addDays(today, AHEAD_DAYS);
    body.bookings = await bookings(r.slug, body.windowFrom, body.windowTo);
    body.kpis = await dayKpis(r.slug);
    // Insights: this month and last month, hourly
    const month = today.slice(0, 7);
    if (!state[k("insightsAt")] || t0 - state[k("insightsAt")] > HOUR) {
      body.insights.push(await insights(r.slug, month));
      body.insights.push(await insights(r.slug, prevMonth(month)));
      state[k("insightsAt")] = t0;
    }
    // History: one month back per run (bookings + its insights)
    const back = state[k("historyMonth")] ?? prevMonth(month);
    if (back >= HISTORY_FROM && !state[k("historyDone")]) {
      const list = await bookings(r.slug, `${back}-01`, monthEnd(back));
      body.history.push({ from: `${back}-01`, to: monthEnd(back), bookings: list });
      body.insights.push(await insights(r.slug, back));
      const empty = (state[k("emptyMonths")] ?? 0) + (list.length ? 0 : 1);
      state[k("emptyMonths")] = list.length ? 0 : empty;
      state[k("historyMonth")] = prevMonth(back);
      if (empty >= 6 || prevMonth(back) < HISTORY_FROM) {
        state[k("historyDone")] = true;
      }
    }
  } catch (e) {
    body.ok = false;
    body.billingBlocked = Boolean(e.billing);
    body.error = String(e.message).slice(0, 300);
    // An unpaid Tableo bill is shown on the Dashboard, not a broken sync
    failed ||= !e.billing;
  }
  log(r.company, body.ok ? "ok" : `FAILED (${body.error})`, `${body.bookings.length} bookings`, body.history.map((h) => `${h.from.slice(0, 7)}:${h.bookings.length}`).join(","));
  try {
    await post(body);
  } catch (e) {
    log(r.company, "post failed", e.message);
    failed = true;
  }
}
await ctx.close();
if (!DRY) {
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
}
log(`done in ${Date.now() - t0} ms, blocked ${blocked.length} non-GET`);
process.exit(failed ? 1 : 0);
