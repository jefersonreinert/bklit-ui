// Shared by fill.mjs, login-agent-pc.mjs and sync.mjs: opens the Lightspeed
// login page in a bar's kept browser window and types that bar's e-mail and
// password (services\.robots\secrets\lightspeed-<bar>.env, filled in by the
// owner; never printed). It replaces whatever Edge autofilled, so each bar's
// window always shows its own account. A PERSON then ticks Cloudflare's
// "Verify you are human" and clicks Log in: that is never automated.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

export const KEEP_PORTS = { vinomad: 9321, "ribs-house": 9322, "the-brew": 9323 };
export const BASE = "https://pos-admin.lsk.lightspeed.app";

export const here = path
  .dirname(new URL(import.meta.url).pathname)
  .replace(/^\/(\w:)/, "$1");
export const ROBOTS = path.join(here, "..", ".robots");
export const secretsFile = (bar) =>
  path.join(ROBOTS, "secrets", `lightspeed-${bar}.env`);
export const profileOf = (bar) => path.join(ROBOTS, "lightspeed", bar);

export function readSecrets(bar) {
  const f = secretsFile(bar);
  if (!fs.existsSync(f)) {
    return null;
  }
  const out = {};
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i > 0 && !line.startsWith("#")) {
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return out.LSK_EMAIL && out.LSK_PASSWORD ? out : null;
}

/** Opens a bar's kept window, minimized, with the robot port. */
export function startKept(profile, port) {
  spawn(
    "cmd.exe",
    [
      "/c",
      "start",
      '""',
      "/min",
      `"${process.env.ROBOT_BROWSER || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"}"`,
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

/** Addresses of a kept browser's tabs, read without attaching; null = closed. */
export async function tabUrls(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json`, {
      signal: AbortSignal.timeout(5000),
    });
    return (await res.json())
      .filter((t) => t.type === "page")
      .map((t) => t.url);
  } catch {
    return null;
  }
}

/**
 * A tab that sat through a long sleep of the PC can stop answering, and then
 * nobody can attach to its browser although the port is open. Opens a fresh
 * tab in the same browser (its login stays) and closes the old ones.
 * Returns whether there was a browser on that port.
 */
export async function freshTab(port) {
  const http = (p, method = "GET") =>
    fetch(`http://127.0.0.1:${port}${p}`, {
      method,
      signal: AbortSignal.timeout(5000),
    });
  try {
    const old = (await (await http("/json")).json()).filter(
      (t) => t.type === "page"
    );
    // The new tab first: closing the last one would close the browser
    const res = await http(`/json/new?${encodeURIComponent(`${BASE}/`)}`, "PUT");
    if (!res.ok) {
      return true;
    }
    for (const t of old) {
      await http(`/json/close/${t.id}`).catch(() => null);
    }
    await new Promise((ok) => setTimeout(ok, 2000));
    return true;
  } catch {
    return false;
  }
}

/** Attaches to the bar's kept window, opening it (minimized) if needed. */
export async function attachBar(bar, start = startKept) {
  const port = KEEP_PORTS[bar];
  const tryAttach = () =>
    chromium
      .connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 3000 })
      .catch(() => null);
  let browser = (await tryAttach()) ?? (await tryAttach());
  if (!browser && (await freshTab(port))) {
    browser = await tryAttach();
  }
  if (!browser && start) {
    start(profileOf(bar), port);
    for (let i = 0; i < 20 && !browser; i++) {
      await new Promise((ok) => setTimeout(ok, 1000));
      browser = await tryAttach();
    }
  }
  return browser;
}

/**
 * Shows the bar's login form, filled in, in its window's own tab.
 * Returns "filled", "logged-in" (no form: already signed in) or a reason.
 */
export async function openLogin(ctx, bar, { front = false } = {}) {
  const s = readSecrets(bar);
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  if (!/id\.lightspeed\.app\/login/.test(page.url())) {
    await page
      .goto(`${BASE}/api/oauth/login?returnTo=%2F`, {
        waitUntil: "domcontentloaded",
        timeout: 60_000,
      })
      .catch(() => null);
  }
  const user = page.locator("#username");
  const form = await user
    .waitFor({ timeout: 30_000 })
    .then(() => true)
    .catch(() => false);
  if (front) {
    await page.bringToFront().catch(() => {});
  }
  if (!form) {
    return "logged-in";
  }
  if (!s) {
    return `no e-mail/password in ${secretsFile(bar)}`;
  }
  await user.fill(s.LSK_EMAIL);
  await page.locator("#password").fill(s.LSK_PASSWORD);
  return "filled";
}
