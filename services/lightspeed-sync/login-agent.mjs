// Lightspeed login agent: makes "Renovar login" on the Dashboard work
// without anyone on the server. Every 10 s it asks Convex for pending
// requests (GET /lightspeed-bo/login-requests); for one, it opens the bar's
// Lightspeed login on a temporary remote screen (login.sh), types the
// bar's e-mail and password (from its secrets file), and posts the link
// and one-time screen password back (POST /lightspeed-bo/login-state). A
// PERSON then ticks Cloudflare's "Verify you are human" — that check is
// never automated. When the new login appears in the profile, the screen
// closes and a sync runs. Unused screens close after 20 minutes.
//
// Env: same /etc/lightspeed-sync.env (LSB_POST_URL, LSB_TOKEN,
// LSB_ACCOUNTS with "secrets": path of the bar's LSK_EMAIL/LSK_PASSWORD file).

import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const SITE = (process.env.LSB_POST_URL || "").replace(
  /\/lightspeed-bo\/sync$/,
  ""
);
const TOKEN = process.env.LSB_TOKEN || "";
const LOGIN = path.join(
  path.dirname(new URL(import.meta.url).pathname),
  "login.sh"
);
const accounts = JSON.parse(process.env.LSB_ACCOUNTS || "[]");
const OPEN_MS = 20 * 60_000;
const log = (...a) => console.log(new Date().toISOString(), ...a);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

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

function readSecrets(file) {
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) {
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return out;
}

/** Newest creation time (ms) of the Lightspeed ID login cookie in a profile. */
async function loginCreatedAt(profile) {
  const db = path.join(profile, "Default", "Cookies");
  if (!fs.existsSync(db)) {
    return 0;
  }
  const py = `import sqlite3,shutil,tempfile,os
t=tempfile.mktemp(); shutil.copy(${JSON.stringify(db)}, t)
c=sqlite3.connect(t)
r=c.execute("select max(creation_utc) from cookies where name like '_ls_oidc_auth_token__%'").fetchone()[0]
os.remove(t); print(int((r or 0)/1000 - 11644473600*1000))`;
  try {
    const { stdout } = await run("python3", ["-c", py]);
    return Number(stdout.trim()) || 0;
  } catch {
    return 0;
  }
}

/** Removes the Lightspeed / Lightspeed ID cookies of a (copied) profile. */
async function clearLightspeedCookies(profile) {
  const db = path.join(profile, "Default", "Cookies");
  if (!fs.existsSync(db)) {
    return;
  }
  const py = `import sqlite3
c=sqlite3.connect(${JSON.stringify(db)})
c.execute("delete from cookies where host_key like '%lightspeed.app' or host_key like '%lsk-prod.app'")
c.commit()`;
  await run("python3", ["-c", py]);
}

async function xdotool(args) {
  await run("xdotool", args, { env: { ...process.env, DISPLAY: ":7" } });
}

/** Whether the remote screen still shows a Lightspeed ID window. */
async function stillOnLogin() {
  try {
    const { stdout } = await run("xdotool", ["search", "--name", "Lightspeed ID"], { env: { ...process.env, DISPLAY: ":7" } });
    return stdout.trim() !== "";
  } catch {
    return false;
  }
}

/** Screenshot of the remote screen, kept for troubleshooting. */
async function snap(name) {
  await run("import", ["-window", "root", `/var/log/lightspeed-login-${name}.png`], { env: { ...process.env, DISPLAY: ":7" } }).catch(() => undefined);
}

async function serve(req) {
  const acc = accounts.find((a) => a.company === req.company);
  if (!acc?.profile) {
    await state(req.id, "failed", {
      error: "Bar sem perfil configurado no servidor.",
    });
    return;
  }
  await state(req.id, "opening");
  // Work on a copy of the profile without the Lightspeed cookies: the login
  // form shows even while the old login still works (so the 14 days really
  // start again), and the sync keeps using the old login meanwhile. The
  // copy replaces the profile only once the new login is in.
  const renew = `${acc.profile}.renew`;
  await run("rm", ["-rf", "--", renew]);
  await run("cp", ["-a", acc.profile, renew]);
  await run("rm", ["-f", "--", path.join(renew, "SingletonLock"), path.join(renew, "SingletonCookie"), path.join(renew, "SingletonSocket")]);
  await clearLightspeedCookies(renew);
  const before = await loginCreatedAt(renew);
  const out = await new Promise((resolve) => {
    const p = spawn(LOGIN, [renew]);
    let text = "";
    p.stdout.on("data", (d) => {
      text += d;
    });
    p.on("close", () => resolve(text));
  });
  const m = out.match(
    /(https:\/\/\S+trycloudflare\.com)\/vnc\.html\s+\(screen password: (\w+)\)/
  );
  if (!m) {
    await run(LOGIN, ["stop"]).catch(() => undefined);
    await state(req.id, "failed", {
      error: "A tela remota não abriu (túnel).",
    });
    return;
  }
  // Type the bar's e-mail and password into the login form (not the human
  // check) — only when the window really is the Lightspeed login page
  await wait(12_000);
  let title = "";
  try {
    // No window manager on the remote screen: look the window up by name
    title = (await run("xdotool", ["search", "--name", "Lightspeed ID"], { env: { ...process.env, DISPLAY: ":7" } })).stdout.trim()
      ? "Lightspeed ID"
      : "";
  } catch {
    title = "";
  }
  if (/Lightspeed ID/i.test(title) && acc.secrets && fs.existsSync(acc.secrets)) {
    try {
      const s = readSecrets(acc.secrets);
      // Click inside each field (900 px wide screen: the form is x 49–414,
      // Username at y≈599, Password at y≈660) rather than relying on Tab:
      // a click that misses left the password in the Username field
      await xdotool(["mousemove", "230", "599", "click", "1"]);
      await wait(600);
      await xdotool(["key", "ctrl+a", "BackSpace"]);
      await xdotool(["type", "--delay", "40", s.LSK_EMAIL || ""]);
      await wait(400);
      await xdotool(["mousemove", "230", "660", "click", "1"]);
      await wait(600);
      await xdotool(["key", "ctrl+a", "BackSpace"]);
      await xdotool(["type", "--delay", "40", s.LSK_PASSWORD || ""]);
    } catch (e) {
      log("prefill", e.message);
    }
  }
  await state(req.id, "open", { url: `${m[1]}/vnc.html`, password: m[2] });
  log(`${req.company}: login screen open`);
  const t0 = Date.now();
  let finished = "closed";
  let sawLogin = false;
  while (Date.now() - t0 < OPEN_MS) {
    await wait(5000);
    if ((await loginCreatedAt(renew)) > before) {
      await wait(6000); // let the Backoffice finish its redirects
      // Still on a Lightspeed ID page (an error after Log in): keep the
      // screen open so the person can read it and try again
      if (await stillOnLogin()) {
        sawLogin = true;
        await snap(`${req.company}-after-login`);
        continue;
      }
      finished = "done";
      break;
    }
  }
  if (finished !== "done" && sawLogin) {
    finished = "done"; // a login did happen: keep it, as before
  }
  await run(LOGIN, ["stop"]).catch(() => undefined);
  if (finished === "done") {
    // Swap in the renewed profile between sync runs
    await wait(3000);
    for (let i = 0; i < 60; i++) {
      const active = await run("systemctl", ["is-active", "--quiet", "lightspeed-sync.service"]).then(() => true, () => false);
      if (!active) {
        break;
      }
      await wait(5000);
    }
    await run("rm", ["-rf", "--", `${acc.profile}.old`]);
    await run("mv", [acc.profile, `${acc.profile}.old`]);
    await run("mv", [renew, acc.profile]);
    await run("rm", ["-rf", "--", `${acc.profile}.old`]);
  } else {
    await run("rm", ["-rf", "--", renew]).catch(() => undefined);
  }
  await state(req.id, finished);
  log(`${req.company}: ${finished}`);
  if (finished === "done") {
    await run("systemctl", [
      "start",
      "--no-block",
      "lightspeed-sync.service",
    ]).catch(() => undefined);
  }
}

log("login agent up,", accounts.length, "bars");
for (;;) {
  try {
    const { requests } = await api("/lightspeed-bo/login-requests");
    const req = requests?.[0];
    if (req) {
      log(`${req.company}: login requested`);
      await serve(req);
    }
  } catch (e) {
    log("poll", e.message);
  }
  await wait(10_000);
}
