// "Renovar login" on the Dashboard, on this PC: every 5 s it asks the local
// Convex for login requests (GET /lightspeed-bo/login-requests). For one, a
// short separate process (login-step.mjs) shows that bar's login form with
// its e-mail and password typed, and lets go of the window. A PERSON then
// logs in at the PC, in a window nothing is attached to; when the Backoffice
// opens, the request is marked done. Started (once) by sync.mjs.
//
// Env (robots.env): LSB_POST_URL, LSB_TOKEN, LSB_ACCOUNTS.

import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { BASE, KEEP_PORTS, ROBOTS, here, tabUrls } from "./prefill.mjs";

const SITE = (process.env.LSB_POST_URL || "").replace(/\/lightspeed-bo\/sync$/, "");
const TOKEN = process.env.LSB_TOKEN || "";
const accounts = JSON.parse(process.env.LSB_ACCOUNTS || "[]");
const PID = path.join(ROBOTS, "login-agent.pid");
const OPEN_MS = 20 * 60_000;
const log = (...a) => console.log(new Date().toISOString(), ...a);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// One agent at a time
try {
  const old = Number(fs.readFileSync(PID, "utf8"));
  if (old && old !== process.pid) {
    process.kill(old, 0);
    process.exit(0);
  }
} catch {
  // not running
}
fs.writeFileSync(PID, String(process.pid));

async function api(pathname, body) {
  const res = await fetch(`${SITE}${pathname}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", "x-lsb-token": TOKEN },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`${pathname} ${res.status}`);
  }
  return res.json();
}
const state = (id, status, extra = {}) =>
  api("/lightspeed-bo/login-state", { id, status, ...extra }).catch((e) =>
    log("state", e.message)
  );

/** Runs one step in the bar's window; the process ends = nothing attached. */
function run(acc, step) {
  return new Promise((ok) => {
    execFile(
      process.execPath,
      [path.join(here, "login-step.mjs"), acc.company, String(acc.bid), step],
      { cwd: here, timeout: 150_000, windowsHide: true },
      (err, out) =>
        ok(String(out || "").trim().split(/\r?\n/).pop() || String(err?.message ?? "erro").slice(0, 200))
    );
  });
}

async function serve(req) {
  const bar = req.company;
  const acc = accounts.find((a) => a.company === bar);
  if (!(KEEP_PORTS[bar] && acc)) {
    await state(req.id, "failed", { error: `bar desconhecido: ${bar}` });
    return;
  }
  await state(req.id, "opening");
  const r = await run(acc, "open");
  log(`${bar}: login window ${r}`);
  if (r === "logged-in") {
    // Already signed in: leave it as it is
    await state(req.id, "done");
    return;
  }
  if (r !== "filled") {
    await state(req.id, "failed", { error: r });
    return;
  }
  await state(req.id, "open");
  // From here the person is alone in the window. Only the browser's list of
  // open tabs is read (plain HTTP, no connection to the page).
  const until = Date.now() + OPEN_MS;
  let gone = 0;
  let inside = 0;
  while (Date.now() < until) {
    await wait(2000);
    const urls = await tabUrls(KEEP_PORTS[bar]);
    gone = urls?.length ? 0 : gone + 1;
    if (gone >= 3) {
      await state(req.id, "closed");
      log(`${bar}: window closed`);
      return;
    }
    // On the Backoffice for some seconds = the login went through
    inside = urls?.some((u) => u.startsWith(BASE)) ? inside + 1 : 0;
    if (inside < 3) {
      continue;
    }
    inside = 0;
    const c = await run(acc, "check");
    if (c === "logged-in") {
      await state(req.id, "done");
      log(`${bar}: logged in`);
      return;
    }
    if (c === "wrong-account") {
      log(`${bar}: wrong account, form shown again`);
      await run(acc, "open");
    }
  }
  await state(req.id, "closed");
}

log("login agent (PC) up");
for (;;) {
  try {
    const { requests } = await api("/lightspeed-bo/login-requests");
    if (requests?.[0]) {
      log(`${requests[0].company}: login requested`);
      await serve(requests[0]);
    }
  } catch (e) {
    log("poll", e.message);
  }
  await wait(5000);
}
