// One short step in a bar's kept window, run by login-agent-pc.mjs as its own
// process, so nothing stays attached to the window when it ends: the person
// logs in alone in an ordinary browser window.
//
//   node login-step.mjs <bar> <bid> open    form shown with e-mail/password
//   node login-step.mjs <bar> <bid> check   is this bar signed in?
//
// Last line printed: "logged-in", "filled", "wrong-account", "no" or a reason.

import { BASE, attachBar, openLogin } from "./prefill.mjs";

const [bar, bid, step] = process.argv.slice(2);
const end = (msg) => {
  console.log(msg);
  process.exit(0);
};

const browser = await attachBar(bar);
if (!browser) {
  end("a janela do bar nao abriu");
}
const ctx = browser.contexts()[0];

/** 200 = signed in to this bar, 403 = another account, else not signed in. */
async function status() {
  const page = ctx.pages()[0];
  if (!page?.url().startsWith(BASE)) {
    return 0;
  }
  return await page
    .evaluate(
      async (id) =>
        (await fetch(`/api/business-info/v2/businesses/${id}`, { credentials: "include" })).status,
      bid
    )
    .catch(() => 0);
}

async function show() {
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
    await page.bringToFront();
  } catch {
    // the window is open anyway
  }
}

const now = await status();
if (now === 200) {
  end("logged-in");
}
if (step === "check") {
  end(now === 403 ? "wrong-account" : "no");
}
// Not signed in to this bar: the window may hold another bar's account
await ctx.clearCookies();
const r = await openLogin(ctx, bar);
if (r === "logged-in") {
  end((await status()) === 200 ? "logged-in" : "o formulario de login nao abriu");
}
await show();
end(r);
