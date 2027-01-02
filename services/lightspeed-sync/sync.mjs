// Lightspeed K-Series Backoffice -> Casa Brasa read-only report sync.
//
// Opens https://pos-admin.lsk.lightspeed.app with a browser profile that a
// person logged into once (the login has a Cloudflare human check, so it is
// never automated: see login.sh), reads the report endpoints the Backoffice
// pages themselves use (GET only), and posts one JSON snapshot per bar to
// the Convex HTTP route POST /lightspeed-bo/sync.
//
// READ-ONLY: every request that is not GET/HEAD/OPTIONS is aborted, so
// nothing can be created, changed or deleted in Lightspeed.
//
// Env (see /etc/lightspeed-sync.env):
//   LSB_POST_URL  https://<convex-site>/lightspeed-bo/sync
//   LSB_TOKEN     shared secret (Convex env LSB_TOKEN), sent as x-lsb-token
//   LSB_ACCOUNTS  JSON list of bars:
//                 [{"company":"vinomad","bid":"112355","blid":"1930…",
//                   "profile":"/var/lib/lightspeed-sync/profile"}, …]
//                 Bars reachable from the same Lightspeed login share a
//                 profile (one browser); a bar with its own login has its
//                 own profile (login.sh <profile>).
//   LSB_COMPANY / LSB_BID / LSB_BLID / LSB_PROFILE  single bar (old form)
//   LSB_STATE     state file (default /var/lib/lightspeed-sync/state.json)
//   LSB_OUT       write the snapshots to this file instead of posting (dry run)
//   LSB_FORCE=1   run every report group now
//   LSB_ONLY      run only this company

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { freshTab, openLogin, tabUrls } from "./prefill.mjs";

const BASE = "https://pos-admin.lsk.lightspeed.app";
const DEFAULT_PROFILE = "/var/lib/lightspeed-sync/profile";
const STATE = process.env.LSB_STATE || "/var/lib/lightspeed-sync/state.json";
const FORCE = process.env.LSB_FORCE === "1";
const DRY = Boolean(process.env.LSB_OUT);

let accounts = [];
try {
  accounts = JSON.parse(process.env.LSB_ACCOUNTS || "[]");
} catch {
  console.error("LSB_ACCOUNTS is not valid JSON");
  process.exit(2);
}
if (!accounts.length) {
  accounts = [
    {
      company: process.env.LSB_COMPANY || "vinomad",
      bid: process.env.LSB_BID || "112355",
      blid: process.env.LSB_BLID || "1930252792102914",
      profile: process.env.LSB_PROFILE || DEFAULT_PROFILE,
    },
  ];
}
if (process.env.LSB_ONLY) {
  accounts = accounts.filter((a) => a.company === process.env.LSB_ONLY);
}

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
const PERIODS = ["today", "week", "month", "year", "yesterday"];
/** History days of report breakdowns read per run (5 GETs per day). */
const DAY_REPORTS_PER_RUN = Number(process.env.LSB_DAY_REPORTS_PER_RUN) || 30;
/** History days of product sales read per run (1–2 GETs per day). */
const PRODUCT_DAYS_PER_RUN = 30;

const log = (...a) => console.log(new Date().toISOString(), ...a);

let state = {};
try {
  state = JSON.parse(fs.readFileSync(STATE, "utf8"));
} catch {
  state = {};
}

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

/* ------------------------------ one browser ------------------------------ */

/**
 * Each bar's profile has its own browser that stays open (minimized) on this
 * PC, so the Lightspeed ID session, which lives only while the browser is
 * open, survives between syncs and keeps renewing the Backoffice session.
 * The person logs in once in that window; the sync only adds a tab to it.
 */
const KEEP_PORTS = { vinomad: 9321, "ribs-house": 9322, "the-brew": 9323 };
const keepPort = (profile) => KEEP_PORTS[path.basename(profile)];
const KEEP =
  process.platform === "win32" &&
  Boolean(process.env.ROBOT_BROWSER) &&
  process.env.LSB_KEEP_BROWSER !== "0";

async function attach(port) {
  try {
    return await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
      timeout: 5000,
    });
  } catch {
    return null;
  }
}

/** A browser has this profile open (Windows keeps its lockfile locked). */
function profileOpen(profile) {
  try {
    fs.closeSync(fs.openSync(path.join(profile, "lockfile"), "r+"));
    return false;
  } catch (err) {
    return err.code === "EBUSY" || err.code === "EPERM";
  }
}

/** Opens the bar's kept browser, minimized, when it is not running. */
function startKept(profile, port) {
  spawn(
    "cmd.exe",
    [
      "/c",
      "start",
      '""',
      "/min",
      `"${process.env.ROBOT_BROWSER}"`,
      `--user-data-dir="${profile}"`,
      `--remote-debugging-port=${port}`,
      "--remote-debugging-address=127.0.0.1",
      "--no-first-run",
      "--no-default-browser-check",
      `${BASE}/`,
    ],
    { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true }
  ).unref();
}

function readOnly(target, blocked) {
  return target.route("**/*", (route) => {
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
}

async function openBrowser(profile, blocked) {
  const port = KEEP ? keepPort(profile) : undefined;
  if (port) {
    // A person is at the login form: do not even attach to their window
    if ((await tabUrls(port))?.some((u) => u.startsWith("https://id.lightspeed.app/"))) {
      throw loginError("Lightspeed login in progress in the bar's window");
    }
    let browser = (await attach(port)) ?? (await attach(port));
    if (!browser && (await freshTab(port))) {
      log(`${path.basename(profile)}: window not answering, opened a fresh tab`);
      browser = await attach(port);
    }
    if (!browser && profileOpen(profile)) {
      // Opened the old way (no robot port): don't pop windows into it
      throw loginError(
        "the bar's Lightspeed window is open without the robot port: close it and open it again with login.ps1"
      );
    }
    if (!browser) {
      startKept(profile, port);
      for (let i = 0; i < 15 && !browser; i++) {
        await new Promise((ok) => setTimeout(ok, 1000));
        browser = await attach(port);
      }
    }
    if (browser) {
      const ctx = browser.contexts()[0];
      // Someone is logging in in this window right now: don't start a
      // second sign-on beside theirs.
      if (
        ctx
          .pages()
          .some((p) => /id\.lightspeed\.app|challenges\.cloudflare/.test(p.url()))
      ) {
        throw loginError("Lightspeed login in progress in the bar's window");
      }
      // Reuse the window's own tab: a new page would pop up a new (blank)
      // window every sync. The read-only rule is lifted again afterwards.
      const page = ctx.pages()[0] ?? (await ctx.newPage());
      await readOnly(page, blocked);
      return {
        ctx,
        page,
        kept: true,
        close: async () => {
          await page.unroute("**/*").catch(() => {});
        },
      };
    }
  }
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    ...(process.env.ROBOT_BROWSER ? { executablePath: process.env.ROBOT_BROWSER } : {}),
    args: ["--no-sandbox"],
  });
  await readOnly(ctx, blocked);
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  return { ctx, page, close: () => ctx.close() };
}

function loginError(msg) {
  const e = new Error(msg);
  e.login = true;
  return e;
}

/** GET a Backoffice API path from inside the logged-in page. */
function getter(page) {
  return async function get(pathAndQuery, tries = 3) {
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
        throw loginError(`login required (${r.status})`);
      }
      if (r.status < 500 && r.status !== 429) {
        throw new Error(`${r.status} ${pathAndQuery.slice(0, 80)}`);
      }
      await new Promise((ok) => setTimeout(ok, 1000 * 2 ** i));
    }
    throw new Error(`gave up ${pathAndQuery.slice(0, 80)}`);
  };
}

async function ensureLoggedIn(page, get) {
  const settle = async () => {
    // The app may bounce through Lightspeed ID to refresh its session
    for (let i = 0; i < 30 && !page.url().startsWith(BASE); i++) {
      await page.waitForTimeout(1000);
    }
    return page.url().startsWith(BASE);
  };
  const me = async () => {
    try {
      const m = await get("/api/me", 1);
      return Boolean(m?.username || m?.attributes);
    } catch {
      return false;
    }
  };
  await page.goto(`${BASE}/`, {
    waitUntil: "domcontentloaded",
    timeout: 90_000,
  });
  if ((await settle()) && (await me())) {
    return;
  }
  // The Backoffice's own session (~2 h) ran out: renew it the way the app
  // does, through Lightspeed ID single sign-on (redirects only, no form).
  // Only when that lands on the login form is a person needed.
  // When single sign-on needs a person, its form POST is blocked (read-only)
  // and the navigation aborts: that also means "log in again".
  try {
    await page.goto(`${BASE}/api/oauth/login?returnTo=%2F`, {
      waitUntil: "domcontentloaded",
      timeout: 90_000,
    });
  } catch (err) {
    // A slow page or no internet says nothing about the login
    if (!/ERR_ABORTED/.test(String(err.message))) {
      throw err;
    }
    throw loginError(
      `Lightspeed session expired: log in again (${String(err.message || err).split("\n")[0].slice(0, 120)})`
    );
  }
  if (!(await settle())) {
    throw loginError("Lightspeed session expired: log in again (login.sh)");
  }
  for (let i = 0; i < 5; i++) {
    if (await me()) {
      return;
    }
    await page.waitForTimeout(2000);
  }
  throw loginError("not logged in");
}

/* ------------------------------- one bar --------------------------------- */

async function syncBar(acc, get, t0) {
  const { company } = acc;
  const BID = String(acc.bid);
  const BLID = String(acc.blid);
  const key = (k) => `${company}:${k}`;
  const due = (k) =>
    FORCE || !state[key(k)] || t0 - state[key(k)] >= EVERY[k] - 30_000;

  const ins = (endpoint, params) => {
    const q = new URLSearchParams({ country_code: "MT", ...params });
    return get(
      `/api/insights-service/${endpoint}?${q}`.replace(
        /location_ids=/g,
        "location_ids%5B%5D="
      )
    );
  };
  const totals = (j) => j.data?.[BLID]?.totals ?? null;

  const snap = {
    company,
    takenAt: t0,
    ok: true,
    needsLogin: false,
    location: null,
    days: [],
    reports: [],
    productDays: [],
    dayReports: [],
  };
  const done = [];

  const biz = await get(`/api/business-info/v2/businesses/${BID}`);
  const L = (biz.locations ?? []).find((l) => String(l.id) === BLID) ?? {};
  snap.location = {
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
  const today = businessToday(snap.location.timezone, snap.location.startOfDay);
  const ranges = {
    today: [today, today],
    yesterday: [addDays(today, -1), addDays(today, -1)],
    week: [weekStart(today, snap.location.startOfWeek), today],
    month: [`${today.slice(0, 8)}01`, today],
    year: [`${today.slice(0, 5)}01-01`, today],
  };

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

  // Daily history: last 40 days each run, since last year every 6 h
  // The whole list of days while a history backfill is still going on
  if (
    due("history") ||
    !state[key("productsBackfill")] ||
    !state[key("dayReportsBackfill")]
  ) {
    snap.days = await days(`${Number(today.slice(0, 4)) - 1}-01-01`, today);
    done.push("history");
  } else {
    snap.days = await days(addDays(today, -40), today);
  }

  // Staff groups are needed for the per-employee report
  let staffGroups = state[key("staffGroups")] ?? [];
  if (due("config") || !staffGroups.length) {
    const c = (kind, data) =>
      snap.reports.push({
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
    const groups = await get(
      `/api/insights-service/configuration/business/staff_groups?business_id=${BID}`
    );
    c("staffGroups", groups);
    const servers = await get(
      `/api/insights-service/server_details?country_code=MT&location_id=${BLID}`
    );
    c(
      "staff",
      (servers.data ?? []).map((s) => ({
        id: String(s.server_id),
        name: [s.first_name, s.last_name].filter(Boolean).join(" ").trim(),
        job: s.job_title ?? "",
      }))
    );
    staffGroups = (Array.isArray(groups) ? groups : []).map((g) =>
      String(g.id)
    );
    state[key("staffGroups")] = staffGroups;
    done.push("config");
  }
  // Which staff group each employee is in (Managers, Sales…): one Staff
  // performance read per group over the last 3 years, refreshed with the
  // config (also posted, so the app can place older days). The
  // per-employee rows do not say it themselves.
  let groupOf = state[key("staffGroupOf")];
  if (staffGroups.length && (done.includes("config") || !groupOf)) {
    groupOf = {};
    for (const g of staffGroups) {
      const q = new URLSearchParams({
        country_code: "MT",
        range_start: addDays(today, -1095),
        range_end: today,
        interval: "month",
      });
      const j = await get(
        `/api/insights-service/sales/shifts/detailed?${q}&location_ids%5B%5D=${BLID}&server_group_ids%5B%5D=${g}`
      );
      const title =
        j.data?.[BLID]?.server_groups?.[g]?.[0]?.title ?? String(g);
      for (const [id, rows] of Object.entries(
        j.data?.[BLID]?.individual_servers ?? {}
      )) {
        if ((rows ?? []).length && !groupOf[id]) {
          groupOf[id] = title;
        }
      }
    }
    state[key("staffGroupOf")] = groupOf;
    snap.reports.push({
      period: "config",
      kind: "staffGroupOf",
      from: today,
      to: today,
      data: groupOf,
    });
  }
  groupOf ??= {};
  // Staff rows gained group, VAT, refunds and losses (v3) and payments
  // per employee (v4): read every
  // day's report breakdowns again (a batch per run; a one-off run with
  // LSB_FORCE=1 LSB_DAY_REPORTS_PER_RUN=1000 does the whole history)
  if (state[key("staffV")] !== 4) {
    state[key("dayReportsDone")] = [];
    state[key("staffGroupOf")] = undefined;
    state[key("staffV")] = 4;
  }

  /** Every product sold on one business day (paged, 100 at a time). */
  async function productDay(day) {
    const include = [
      "totalQuantity",
      "totalAmountInCents",
      "taxAmountInCents",
      "netAmountInCents",
      "discountedQuantity",
      "discountedAmountInCents",
      "offeredQuantity",
      "offeredAmountInCents",
      "lossQuantity",
      "lossAmountInCents",
      "returnedQuantity",
      "returnedAmountInCents",
      "costAmountInCents",
    ].join(",");
    const out = [];
    for (let offset = 0; offset < 3000; offset += 100) {
      const q = new URLSearchParams({
        businessLocations: BLID,
        offset: String(offset),
        limit: "100",
        startDate: day,
        endDate: day,
        include,
      });
      const j = await get(`/api/reporting/v1/${BID}/product/products?${q}`);
      const rows = j.data?.products ?? [];
      for (const r of rows) {
        out.push({
          id: String(r.id ?? r.name),
          name: String(r.name ?? ""),
          group: r.accountingGroup ?? "",
          type: r.type ?? "ITEM",
          qty: num(r.totalQuantity),
          gross: num(r.totalAmountInCents),
          net: num(r.netAmountInCents),
          tax: num(r.taxAmountInCents),
          discQty: num(r.discountedQuantity),
          disc: num(r.discountedAmountInCents),
          offQty: num(r.offeredQuantity),
          off: num(r.offeredAmountInCents),
          lossQty: num(r.lossQuantity),
          loss: num(r.lossAmountInCents),
          retQty: num(r.returnedQuantity),
          ret: num(r.returnedAmountInCents),
          cost: num(r.costAmountInCents),
        });
      }
      if (rows.length < 100) {
        break;
      }
    }
    return out;
  }

  async function periodReports(period, from, to) {
    const r = { range_start: from, range_end: to };
    const loc = { location_ids: BLID, ...r };
    const span = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    const out = [];
    const push = (kind, data) => out.push({ period, kind, from, to, data });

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
      push("tempo", await tempo(from));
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
      totals(
        await ins("products/product_groups", { ...loc, interval: "month" })
      )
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
    push("staff", await staff(from, to));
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

  /**
   * What each employee took per payment method (Cash, Visa, Wolt…):
   * tickets, amount and tips — the Sales report's payments by POS user.
   */
  async function staffPayments(from, to) {
    if (!staffGroups.length) {
      return [];
    }
    const q = new URLSearchParams({
      country_code: "MT",
      range_start: from,
      range_end: to,
      interval: "month",
    });
    let qs = `${q}&location_ids%5B%5D=${BLID}`;
    for (const g of staffGroups) {
      qs += `&server_group_ids%5B%5D=${g}`;
    }
    const j = await get(
      `/api/insights-service/sales/payment_methods/detailed?${qs}`
    );
    const per = j.data?.[BLID]?.individual_servers ?? {};
    return Object.entries(per)
      .map(([id, rows]) => ({
        id,
        methods: (rows ?? [])
          .map((m) => ({
            code: String(m.code ?? ""),
            name: String(m.name ?? ""),
            checks: num(m.guest_checks),
            total: num(m.total),
            tips: num(m.tips),
          }))
          .filter((m) => m.total || m.checks || m.tips),
      }))
      .filter((r) => r.methods.length);
  }

  /** Sales per employee (Staff performance), summed over the period. */
  async function staff(from, to) {
    if (!staffGroups.length) {
      return [];
    }
    const q = new URLSearchParams({
      country_code: "MT",
      range_start: from,
      range_end: to,
      interval: "month",
    });
    let qs = `${q}&location_ids%5B%5D=${BLID}`;
    for (const g of staffGroups) {
      qs += `&server_group_ids%5B%5D=${g}`;
    }
    const j = await get(`/api/insights-service/sales/shifts/detailed?${qs}`);
    const per = j.data?.[BLID]?.individual_servers ?? {};
    return Object.entries(per)
      .map(([id, rows]) => {
        const t = {
          id,
          gross: 0,
          net: 0,
          orders: 0,
          covers: 0,
          comps: 0,
          discounts: 0,
          voids: 0,
          minutes: 0,
          paid: 0,
          tips: 0,
          taxes: 0,
          refunds: 0,
          losses: 0,
          surcharges: 0,
          title: "",
          group: groupOf[id] ?? "",
        };
        for (const s of rows ?? []) {
          t.gross += num(s.gross_sales);
          t.net += num(s.net_sales);
          t.orders += num(s.guest_checks);
          t.covers += num(s.covers);
          t.comps += num(s.comps);
          t.discounts += num(s.discounts);
          t.voids += num(s.voids);
          t.minutes += num(s.staff_worked_minutes);
          t.paid += num(s.earned_payments);
          t.tips += num(s.earned_tips);
          t.taxes += num(s.taxes);
          t.refunds += num(s.refunds);
          t.losses += num(s.losses);
          t.surcharges += num(s.surcharges);
          t.title ||= String(s.title ?? "").replace(/^,\s*/, "");
        }
        return t;
      })
      .filter((t) => t.gross || t.orders || t.minutes);
  }

  /** Tempo (service times) of one business day; null when not available. */
  async function tempo(day) {
    try {
      const j = await get(
        `/api/tempo/v1/metrics/overview?businessLocationId=${BLID}&tradingDayDate=${day}&emptiestTablesLimit=5`,
        1
      );
      const tables = Object.fromEntries((j.tables ?? []).map((t) => [t.id, t]));
      const plans = Object.fromEntries(
        (j.floorPlans ?? []).map((f) => [f.id, f.name])
      );
      const orders = (j.orders ?? []).map((o) => {
        const start = Date.parse(o.startTimestamp);
        const end = Date.parse(o.endTimestamp);
        const t = tables[o.tableId];
        return {
          table: t?.name ?? "",
          area: plans[t?.floorPlanId] ?? "",
          covers: num(o.covers),
          amount: num(o.totalAmount),
          minutes: Number.isFinite(end - start)
            ? Math.round((end - start) / 60_000)
            : null,
          start: o.startTimestamp,
        };
      });
      const m = j.metrics ?? {};
      return {
        avgTurn: m.tableAvgTurnTime ?? null,
        betweenTurns: m.tableAvgTimeBetweenTurns ?? null,
        occupied: m.tableTotalOccupiedTime ?? null,
        empty: m.tableTotalEmptyTime ?? null,
        emptiest: (m.emptiestTables?.tables ?? []).map((t) => ({
          table: tables[t.tableId]?.name ?? t.tableId,
          seconds: num(t.emptyTime),
        })),
        delays: (m.serviceDelays ?? []).map((d) => ({
          stage: d.stage,
          seconds: num(d.actualDurationSeconds),
          expected: num(d.thresholdSeconds),
          table:
            tables[(j.orders ?? []).find((o) => o.id === d.orderId)?.tableId]
              ?.name ?? "",
          at: d.fromEventTimestamp,
        })),
        orders,
      };
    } catch (err) {
      if (err.login) {
        throw err;
      }
      return null;
    }
  }

  for (const period of PERIODS) {
    if (!due(period)) {
      continue;
    }
    const [from, to] = ranges[period];
    snap.reports.push(...(await periodReports(period, from, to)));
    done.push(period);
  }

  // Sales per product per business day (Product mix / Products report):
  // today and yesterday every run, the last week every 6 h, and every day
  // with sales once (backfill). Feeds the stock through the sheets.
  const closedOf = new Map(snap.days.map((d) => [d.day, d.closed]));
  const want = new Set([today, addDays(today, -1)]);
  if (due("history")) {
    for (let i = 2; i <= 7; i++) {
      want.add(addDays(today, -i));
    }
  }
  // History a batch per run (newest first) until every day with sales is
  // in; a bar with years of sales would not fit one run or one request
  const backfill = !state[key("productsBackfill")];
  const haveProducts = new Set(state[key("productDaysDone")] ?? []);
  const productDayDays = [];
  if (backfill) {
    const todo = snap.days
      .map((d) => d.day)
      .filter((d) => !(haveProducts.has(d) || want.has(d)))
      .sort()
      .reverse();
    for (const d of todo.slice(0, PRODUCT_DAYS_PER_RUN)) {
      want.add(d);
    }
    if (todo.length <= PRODUCT_DAYS_PER_RUN) {
      done.push("productsBackfill");
    }
  }
  for (const day of [...want].sort()) {
    const closed = day < today && closedOf.get(day) !== false;
    snap.productDays.push({ day, closed, products: await productDay(day) });
    if (closed) {
      productDayDays.push(day);
    }
  }

  // Report breakdowns per business day (payments, reductions, VAT, order
  // profiles, staff), so the app can sum any date range. Today and
  // yesterday every run, the last week every 6 h, and the history a few
  // days per run (newest first) until every day with sales is there.
  const have = new Set(state[key("dayReportsDone")] ?? []);
  const dayWant = new Set([today, addDays(today, -1)]);
  if (due("history")) {
    for (let i = 2; i <= 7; i++) {
      dayWant.add(addDays(today, -i));
    }
  }
  // Every day with sales seen so far (the full list only comes with the
  // history read every 6 h), so the backfill goes on between those reads
  const known = new Set([
    ...(state[key("knownDays")] ?? []),
    ...snap.days.filter((d) => d.gross || d.orders).map((d) => d.day),
  ]);
  state[key("knownDays")] = [...known].sort();
  const missing = [...known]
    .filter((d) => !(have.has(d) || dayWant.has(d)))
    .sort()
    .reverse()
    .slice(0, DAY_REPORTS_PER_RUN);
  for (const d of missing) {
    dayWant.add(d);
  }
  const allDays = snap.days.length > 45;
  if (allDays && missing.length < DAY_REPORTS_PER_RUN) {
    done.push("dayReportsBackfill");
  }
  const fetched = [];
  for (const day of [...dayWant].sort()) {
    const loc = {
      location_ids: BLID,
      range_start: day,
      range_end: day,
      interval: "month",
    };
    const push = (kind, data) => snap.dayReports.push({ day, kind, data });
    push("payments", totals(await ins("sales/payment_methods", loc)));
    push("reductions", totals(await ins("sales/reductions", loc)));
    push("taxes", totals(await ins("sales/tax_types", loc)));
    push("profiles", totals(await ins("sales/account_profiles", loc)));
    push("staff", await staff(day, day));
    push("staffPayments", await staffPayments(day, day));
    if (day < today && closedOf.get(day) !== false) {
      fetched.push(day);
    }
  }
  return {
    snap,
    done: done.map(key),
    dayReportDays: fetched,
    productDayDays,
  };
}

/* --------------------------------- run ----------------------------------- */

const t0 = Date.now();

// The PC login agent answers "Renovar login" on the Dashboard; it keeps
// running and exits at once when a copy is already up.
if (KEEP && !DRY) {
  const here = path.dirname(new URL(import.meta.url).pathname).replace(/^\/(\w:)/, "$1");
  const out = fs.openSync(path.join(here, "..", ".robots", "login-agent.log"), "a");
  spawn(process.execPath, [path.join(here, "login-agent-pc.mjs")], {
    cwd: here,
    detached: true,
    stdio: ["ignore", out, out],
    windowsHide: true,
  }).unref();
}

/**
 * Right after the PC wakes up there is no internet for some seconds: wait
 * for it (up to 90 s) instead of reporting a failed sync.
 */
async function online() {
  for (let i = 0; i < 18; i++) {
    try {
      await fetch(`${BASE}/`, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      return true;
    } catch {
      await new Promise((ok) => setTimeout(ok, 5000));
    }
  }
  return false;
}
if (!(await online())) {
  log("no internet: trying anyway");
}

const byProfile = new Map();
for (const a of accounts) {
  const p = a.profile || DEFAULT_PROFILE;
  byProfile.set(p, [...(byProfile.get(p) ?? []), a]);
}

const results = [];
/** A person is logging in with this profile right now (login.sh). */
function inUse(profile) {
  try {
    const target = fs.readlinkSync(path.join(profile, "SingletonLock"));
    const pid = Number(target.split("-").pop());
    if (!pid) {
      return false;
    }
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

for (const [profile, accs] of byProfile) {
  if (!(KEEP && keepPort(profile)) && inUse(profile)) {
    log(`${accs.map((a) => a.company).join(",")}: skipped, login in progress`);
    continue;
  }
  const blocked = [];
  let browser = null;
  let loginErr = null;
  let sessionExpiresAt;
  try {
    browser = await openBrowser(profile, blocked);
    await ensureLoggedIn(browser.page, getter(browser.page));
    // The Lightspeed ID login (14 days, not renewed by use) of this profile
    const tokens = (await browser.ctx.cookies()).filter(
      (c) => /^_ls_oidc_auth_token__/.test(c.name) && c.expires > 0
    );
    if (tokens.length) {
      sessionExpiresAt = Math.min(...tokens.map((c) => c.expires * 1000));
    }
  } catch (err) {
    loginErr = err;
  }
  for (const acc of accs) {
    const started = Date.now();
    let snap;
    let done = [];
    let dayReportDays = [];
    let productDayDays = [];
    if (loginErr) {
      snap = {
        company: acc.company,
        takenAt: t0,
        ok: false,
        needsLogin: Boolean(loginErr.login),
        error: String(loginErr.message).slice(0, 400),
        days: [],
        reports: [],
      };
    } else {
      try {
        ({ snap, done, dayReportDays, productDayDays } = await syncBar(
          acc,
          getter(browser.page),
          t0
        ));
      } catch (err) {
        snap = {
          company: acc.company,
          takenAt: t0,
          ok: false,
          needsLogin: Boolean(err.login),
          error: String(err.message || err).slice(0, 400),
          days: [],
          reports: [],
        };
      }
    }
    snap.ms = Date.now() - started;
    if (sessionExpiresAt) {
      snap.sessionExpiresAt = sessionExpiresAt;
    }
    log(
      `${acc.company}: ${snap.ok ? "ok" : `FAILED (${snap.error})`} ${snap.days.length} days, ${snap.reports.length} reports, ${snap.productDays?.length ?? 0} product days, ${new Set((snap.dayReports ?? []).map((r) => r.day)).size} report days [${done.map((d) => d.split(":")[1]).join(",")}] in ${snap.ms} ms, blocked ${blocked.length} non-GET`
    );
    results.push({ snap, done, dayReportDays, productDayDays });
  }
  await browser?.close().catch(() => {});
  // Sent to the login form by itself: show this bar's own e-mail and
  // password there (Edge may have autofilled another bar's account)
  if (
    browser?.kept &&
    loginErr?.login &&
    !/in progress/.test(loginErr.message) &&
    /id\.lightspeed\.app\/login/.test(browser.page.url())
  ) {
    await browser.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
    await openLogin(browser.ctx, path.basename(profile)).catch(() => {});
  }
}

if (DRY) {
  fs.writeFileSync(
    process.env.LSB_OUT,
    JSON.stringify(results.map((r) => r.snap))
  );
  log("dry run: wrote", process.env.LSB_OUT);
  process.exit(results.every((r) => r.snap.ok) ? 0 : 1);
}

/**
 * The snapshot in parts small enough for one Convex mutation (about 1 s of
 * work each): status + period reports, then the days, product days and
 * day reports in slices.
 */
function parts(snap) {
  const base = {
    ...snap,
    days: [],
    reports: [],
    productDays: [],
    dayReports: [],
  };
  const out = [{ ...base, reports: snap.reports }];
  const slice = (list, n, field) => {
    for (let i = 0; i < (list ?? []).length; i += n) {
      out.push({ ...base, [field]: list.slice(i, i + n) });
    }
  };
  slice(snap.days, 120, "days");
  slice(snap.productDays, 6, "productDays");
  slice(snap.dayReports, 40, "dayReports");
  return out;
}

async function post(body) {
  const res = await fetch(process.env.LSB_POST_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-lsb-token": process.env.LSB_TOKEN || "",
    },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, reply: await res.text() };
}

let allOk = true;
for (const { snap, done, dayReportDays, productDayDays } of results) {
  let res = { ok: true, status: 200, reply: "" };
  const list = parts(snap);
  for (const part of list) {
    res = await post(part);
    if (!res.ok) {
      break;
    }
  }
  log(
    `${snap.company}: post ${list.length} part(s)`,
    res.status,
    res.reply.slice(0, 160)
  );
  if (res.ok && snap.ok) {
    for (const k of done) {
      state[k] = t0;
    }
    const dk = `${snap.company}:dayReportsDone`;
    state[dk] = [
      ...new Set([...(state[dk] ?? []), ...(dayReportDays ?? [])]),
    ].sort();
    const pk = `${snap.company}:productDaysDone`;
    if (!state[`${snap.company}:productsBackfill`]) {
      state[pk] = [
        ...new Set([...(state[pk] ?? []), ...(productDayDays ?? [])]),
      ].sort();
    }
  } else {
    allOk = false;
  }
}
fs.mkdirSync(path.dirname(STATE), { recursive: true });
fs.writeFileSync(STATE, JSON.stringify(state));
process.exit(allOk ? 0 : 1);
