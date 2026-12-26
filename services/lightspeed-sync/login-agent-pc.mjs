// "Renovar login" on the Dashboard, on this PC: every 5 s it asks the local
// Convex for login requests (GET /lightspeed-bo/login-requests). For one, it
// signs that bar's window out, opens the Lightspeed login there with that
// bar's e-mail and password typed (prefill.mjs) and brings it to the front.
// A PERSON ticks "Verify you are human" and clicks Log in; when the bar's
// Backoffice answers, the request is marked done. Started (once) by sync.mjs.
//
// Env (robots.env): LSB_POST_URL, LSB_TOKEN, LSB_ACCOUNTS.

import fs from "node:fs";
import path from "node:path";
import { BASE, KEEP_PORTS, ROBOTS, attachBar, openLogin } from "./prefill.mjs";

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

async function serve(req) {
  const bar = req.company;
  const acc = accounts.find((a) => a.company === bar);
  if (!(KEEP_PORTS[bar] && acc)) {
    await state(req.id, "failed", { error: `bar desconhecido: ${bar}` });
    return;
  }
  await state(req.id, "opening");
  const browser = await attachBar(bar);
  if (!browser) {
    await state(req.id, "failed", { error: "a janela do bar nao abriu" });
    return;
  }
  const ctx = browser.contexts()[0];
  // Sign this window out first: it may hold another bar's account
  await ctx.clearCookies();
  const r = await openLogin(ctx, bar, { front: true });
  if (r !== "filled" && r !== "logged-in") {
    await state(req.id, "failed", { error: r });
    return;
  }
  await state(req.id, "open");
  log(`${bar}: login window ${r}`);
  await restore(browser, ctx);
  const until = Date.now() + OPEN_MS;
  let lastCheck = 0;
  while (Date.now() < until) {
    await wait(1000);
    if (!browser.isConnected() || ctx.pages().length === 0) {
      // The window was closed: a new click opens it again
      await finish(req.id, "closed");
      log(`${bar}: window closed`);
      return;
    }
    const page = ctx.pages()[0];
    // Live picture for the Dashboard, and the clicks/typing sent from it
    const inputs = await remote(req.id, page);
    for (const i of inputs) {
      await apply(page, i).catch((e) => log(`${bar}: input`, e.message));
    }
    if (Date.now() - lastCheck < 4000 || !page.url().startsWith(BASE)) {
      continue;
    }
    lastCheck = Date.now();
    const ok = await page
      .evaluate(
        async (bid) =>
          (await fetch(`/api/business-info/v2/businesses/${bid}`, { credentials: "include" })).status,
        String(acc.bid)
      )
      .catch(() => 0);
    if (ok === 200) {
      await finish(req.id, "done");
      log(`${bar}: logged in`);
      return;
    }
    if (ok === 403) {
      // Signed in with an account that has no access to this bar
      await ctx.clearCookies();
      await openLogin(ctx, bar);
      log(`${bar}: wrong account, form shown again`);
    }
  }
  await finish(req.id, "closed");
}

/** Ends a login and removes its picture. */
async function finish(id, status) {
  await state(id, status);
  await api("/lightspeed-bo/login-remote", { id }).catch(() => null);
}

/** Un-minimizes the window so it keeps drawing (the picture needs it). */
async function restore(browser, ctx) {
  try {
    const page = ctx.pages()[0];
    const t = await ctx.newCDPSession(page);
    const { targetInfo } = await t.send("Target.getTargetInfo");
    const b = await browser.newBrowserCDPSession();
    const { windowId } = await b.send("Browser.getWindowForTarget", {
      targetId: targetInfo.targetId,
    });
    await b.send("Browser.setWindowBounds", {
      windowId,
      bounds: { windowState: "normal" },
    });
  } catch (e) {
    log("restore", e.message);
  }
}

/** Sends the window's picture; returns the inputs waiting for it. */
async function remote(id, page) {
  let body = { id };
  try {
    const [w, h] = await page.evaluate(() => [innerWidth, innerHeight]);
    const jpg = await Promise.race([
      page.screenshot({ type: "jpeg", quality: 55, timeout: 4000 }),
      wait(5000).then(() => null),
    ]);
    if (jpg) {
      body = { id, w, h, data: `data:image/jpeg;base64,${jpg.toString("base64")}` };
    }
  } catch {
    // page navigating: send no picture this time
  }
  const res = await api("/lightspeed-bo/login-remote", body).catch(() => null);
  return res?.inputs ?? [];
}

/** A click (CSS pixels of the page), typed text or one key. */
async function apply(page, i) {
  if (i.kind === "click" && typeof i.x === "number" && typeof i.y === "number") {
    await page.mouse.click(i.x, i.y);
  } else if (i.kind === "type" && i.text) {
    await page.keyboard.type(i.text, { delay: 30 });
  } else if (i.kind === "key" && i.text) {
    await page.keyboard.press(i.text);
  }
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
