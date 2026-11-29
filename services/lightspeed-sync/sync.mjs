// Lightspeed K-Series Backoffice -> Casa Brasa read-only report sync.
//
// Opens https://pos-admin.lsk.lightspeed.app with a browser profile that a
// person logged into once (the login has a Cloudflare human check, so it is
// never automated: see login.sh), reads the report endpoints the Backoffice
// pages themselves use (GET only), and posts one JSON snapshot to the
// Convex HTTP route POST /lightspeed-bo/sync.
//
// READ-ONLY: every request that is not GET/HEAD/OPTIONS is aborted, so
// nothing can be created, changed or deleted in Lightspeed.
//
// Env (see /etc/lightspeed-sync.env):
//   LSB_POST_URL  https://<convex-site>/lightspeed-bo/sync
//   LSB_TOKEN     shared secret (Convex env LSB_TOKEN), sent as x-lsb-token
//   LSB_COMPANY   app company key (default vinomad)
//   LSB_BID / LSB_BLID  business id / business location id
//   LSB_PROFILE   browser profile dir (default /var/lib/lightspeed-sync/profile)
//   LSB_STATE     state file (default /var/lib/lightspeed-sync/state.json)
//   LSB_OUT       write the snapshot to this file instead of posting (dry run)
//   LSB_FORCE=1   run every report group now

import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = "https://pos-admin.lsk.lightspeed.app";
const BID = process.env.LSB_BID || "112355";
const BLID = process.env.LSB_BLID || "1930252792102914";
const COMPANY = process.env.LSB_COMPANY || "vinomad";
const PROFILE = process.env.LSB_PROFILE || "/var/lib/lightspeed-sync/profile";
const STATE = process.env.LSB_STATE || "/var/lib/lightspeed-sync/state.json";
const FORCE = process.env.LSB_FORCE === "1";
const DRY = Boolean(process.env.LSB_OUT);

const MIN = 60_000;
/** How often each report group is refreshed. */
const EVERY = {
  today: 0,
  week: 15 * MIN,
  month: 15 * MIN,
  year: 30 * MIN,
  yesterday: 60 * MIN,
  config: 6 * 60 * MIN,
  history: 6 * 60 * MIN,
};

const t0 = Date.now();
const log = (...a) => console.log(new Date().toISOString(), ...a);

let state = {};
try {
  state = JSON.parse(fs.readFileSync(STATE, "utf8"));
} catch {
  state = {};
}
const due = (k) => FORCE || !state[k] || t0 - state[k] >= EVERY[k] - 30_000;

/* --------------------------------- dates --------------------------------- */

function businessToday(tz, startOfDayMin) {
  const d = new Date(Date.now() - startOfDayMin * MIN);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}`;
}
function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekStart(day, startOfWeek = "MONDAY") {
  const names = [
    "SUNDAY",
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
  ];
  const first = Math.max(0, names.indexOf(startOfWeek));
  const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((wd - first + 7) % 7));
}

/* -------------------------------- browser -------------------------------- */

const blocked = [];
const ctx = await chromium.launchPersistentContext(PROFILE, {
  headless: true,
  args: ["--no-sandbox"],
});
await ctx.route("**/*", (route) => {
  const r = route.request();
  if (!["GET", "HEAD", "OPTIONS"].includes(r.method())) {
    blocked.push(`${r.method()} ${r.url().slice(0, 100)}`);
    return route.abort();
  }
  if (["image", "font", "media"].includes(r.resourceType())) {
    return route.abort();
  }
  return route.continue();
});
const page = ctx.pages()[0] ?? (await ctx.newPage());

async function get(pathAndQuery, tries = 3) {
  for (let i = 0; i < tries; i++) {
    const r = await page.evaluate(async (u) => {
      const res = await fetch(u, { credentials: "include" });
      return { status: res.status, text: await res.text() };
    }, `${BASE}${pathAndQuery}`);
    if (r.status === 200) {
      await new Promise((ok) => setTimeout(ok, 250));
      return JSON.parse(r.text);
    }
    if (r.status === 401 || r.status === 403) {
      const e = new Error(`login required (${r.status})`);
      e.login = true;
      throw e;
    }
    if (r.status < 500 && r.status !== 429) {
      throw new Error(`${r.status} ${pathAndQuery.slice(0, 80)}`);
    }
    await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i));
  }
  throw new Error(`gave up ${pathAndQuery.slice(0, 80)}`);
}

const ins = (endpoint, params) => {
  const q = new URLSearchParams({ country_code: "MT", ...params });
  return get(
    `/api/insights-service/${endpoint}?${q}`.replace(
      /location_ids=/g,
      "location_ids%5B%5D="
    )
  );
};

/* -------------------------------- reading -------------------------------- */

const num = (x) => Number(x) || 0;
function dayRow(d) {
  return {
    day: d.business_day_from,
    closed: Boolean(d.business_day_closed),
    gross: num(d.gross_sales),
    grossWithCovers: num(d.gross_sales_with_covers),
    net: num(d.net_sales),
    orders: num(d.guest_checks),
    covers: num(d.covers),
    ordersNoCovers: num(d.guest_checks_no_covers),
    comps: num(d.comps),
    discounts: num(d.discounts),
    voids: num(d.voids),
    refunds: num(d.refunds),
    losses: num(d.losses),
    taxes: num(d.taxes),
    tips: num(d.tips),
    surcharges: num(d.surcharges),
    total: num(d.total),
    paid: num(d.paid),
    sodUnpaid: num(d.sod_unpaid),
    eodUnpaid: num(d.eod_unpaid),
    sodUnpaidChecks: num(d.sod_unpaid_checks),
    eodUnpaidChecks: num(d.eod_unpaid_checks),
    staffMinutes: num(d.staff_worked_minutes),
  };
}

async function days(from, to) {
  const j = await ins("sales_summary", {
    location_ids: BLID,
    range_start: from,
    range_end: to,
    interval: "day",
  });
  // Days without any movement (e.g. before opening) are not sent
  return (j.data?.[BLID] ?? [])
    .map(dayRow)
    .filter(
      (d) => d.gross || d.orders || d.covers || d.voids || d.comps || d.paid
    );
}

async function periodReports(period, from, to) {
  const r = { range_start: from, range_end: to };
  const loc = { location_ids: BLID, ...r };
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  const out = [];
  const push = (kind, data) => out.push({ period, kind, from, to, data });
  const totals = (j) => j.data?.[BLID]?.totals ?? null;

  if (period === "today" || period === "yesterday") {
    const h = await ins("sales_summary", { ...loc, interval: "hour" });
    push(
      "hours",
      (h.data?.[BLID] ?? []).map((x) => ({
        at: x.interval_from,
        gross: num(x.gross_sales),
        net: num(x.net_sales),
        orders: num(x.guest_checks),
        covers: num(x.covers),
      }))
    );
  }
  push(
    "payments",
    totals(await ins("sales/payment_methods", { ...loc, interval: "month" }))
  );
  push(
    "reductions",
    totals(await ins("sales/reductions", { ...loc, interval: "month" }))
  );
  push(
    "groups",
    totals(await ins("products/product_groups", { ...loc, interval: "month" }))
  );
  push(
    "profiles",
    totals(await ins("sales/account_profiles", { ...loc, interval: "month" }))
  );
  push(
    "taxes",
    totals(await ins("sales/tax_types", { ...loc, interval: "month" }))
  );
  const shifts = await ins("sales/shifts/detailed", {
    ...loc,
    interval: span > 31 ? "month" : "day",
  });
  push("shifts", {
    items: shifts.data?.[BLID]?.items ?? [],
    totals: totals(shifts),
  });
  const items = await get(
    `/api/insights-service/items_by_day?${new URLSearchParams({ location_id: BLID, ...r })}`
  );
  push(
    "items",
    (items.data ?? [])
      .sort((a, b) => num(b.total_gross_sales) - num(a.total_gross_sales))
      .slice(0, 150)
  );
  push(
    "dow",
    (await ins("day_of_week_multi_location", loc)).data?.[BLID] ?? []
  );
  push(
    "tod",
    (await ins("time_of_day_multi_location", loc)).data?.[BLID] ?? []
  );
  return out;
}

const snapshot = {
  company: COMPANY,
  takenAt: t0,
  ok: true,
  needsLogin: false,
  location: null,
  days: [],
  reports: [],
};
const done = [];

try {
  await page.goto(`${BASE}/`, {
    waitUntil: "domcontentloaded",
    timeout: 90_000,
  });
  // The app may bounce through Lightspeed ID to refresh its session
  for (let i = 0; i < 20 && !page.url().startsWith(BASE); i++) {
    await page.waitForTimeout(1000);
  }
  if (!page.url().startsWith(BASE)) {
    const e = new Error("Lightspeed session expired: log in again (login.sh)");
    e.login = true;
    throw e;
  }
  const me = await get("/api/me");
  if (!(me?.username || me?.attributes)) {
    log("me:", JSON.stringify(me).slice(0, 200));
    const e = new Error("not logged in");
    e.login = true;
    throw e;
  }
  const biz = await get(`/api/business-info/v2/businesses/${BID}`);
  const L = (biz.locations ?? []).find((l) => String(l.id) === BLID) ?? {};
  snapshot.location = {
    id: BLID,
    businessId: BID,
    business: biz.name,
    name: L.name ?? biz.name,
    city: L.city,
    currency: biz.currency ?? "EUR",
    timezone: L.timezone ?? "Europe/Malta",
    startOfDay: L.startOfDay ?? 330,
    startOfWeek: L.startOfWeek ?? "MONDAY",
  };
  const tz = snapshot.location.timezone;
  const today = businessToday(tz, snapshot.location.startOfDay);
  const ranges = {
    today: [today, today],
    yesterday: [addDays(today, -1), addDays(today, -1)],
    week: [weekStart(today, snapshot.location.startOfWeek), today],
    month: [`${today.slice(0, 8)}01`, today],
    year: [`${today.slice(0, 5)}01-01`, today],
  };

  // Daily history: last 40 days each run, since last year every 6 h
  if (due("history")) {
    snapshot.days = await days(`${Number(today.slice(0, 4)) - 1}-01-01`, today);
    done.push("history");
  } else {
    snapshot.days = await days(addDays(today, -40), today);
  }

  if (due("config")) {
    const c = (kind, data) =>
      snapshot.reports.push({
        period: "config",
        kind,
        from: today,
        to: today,
        data,
      });
    c(
      "paymentMethods",
      (
        await ins("configuration/locations/payment_methods", {
          location_ids: BLID,
        })
      ).data?.[BLID] ?? []
    );
    c(
      "taxes",
      await get(
        `/api/insights-service/configuration/business/taxes?business_id=${BID}`
      )
    );
    c(
      "groups",
      await get(
        `/api/insights-service/configuration/business/accounting_groups?business_id=${BID}`
      )
    );
    c(
      "profiles",
      await get(
        `/api/insights-service/configuration/business/account_profiles?business_id=${BID}`
      )
    );
    done.push("config");
  }

  for (const period of ["today", "week", "month", "year", "yesterday"]) {
    if (!due(period)) {
      continue;
    }
    const [from, to] = ranges[period];
    snapshot.reports.push(...(await periodReports(period, from, to)));
    done.push(period);
  }
} catch (err) {
  snapshot.ok = false;
  snapshot.needsLogin = Boolean(err.login);
  snapshot.error = String(err.message || err).slice(0, 400);
  log("error:", snapshot.error);
} finally {
  await ctx.close().catch(() => {});
}

snapshot.ms = Date.now() - t0;
const body = JSON.stringify(snapshot);
log(
  `${snapshot.ok ? "ok" : "FAILED"} ${snapshot.days.length} days, ${snapshot.reports.length} reports [${done.join(",")}] in ${snapshot.ms} ms, blocked ${blocked.length} non-GET`
);

if (DRY) {
  fs.writeFileSync(process.env.LSB_OUT, body);
  log("dry run: wrote", process.env.LSB_OUT);
  process.exit(snapshot.ok ? 0 : 1);
}

const res = await fetch(process.env.LSB_POST_URL, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-lsb-token": process.env.LSB_TOKEN || "",
  },
  body,
});
const reply = await res.text();
log("post", res.status, reply.slice(0, 200));
if (res.ok && snapshot.ok) {
  for (const k of done) {
    state[k] = t0;
  }
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(state));
}
process.exit(res.ok && snapshot.ok ? 0 : 1);
