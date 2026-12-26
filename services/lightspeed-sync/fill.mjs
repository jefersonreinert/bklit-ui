// Prefills the Lightspeed login of one bar in its kept browser window:
//   node fill.mjs the-brew
// (see prefill.mjs). A PERSON ticks "Verify you are human" and clicks Log in.

import { KEEP_PORTS, attachBar, openLogin } from "./prefill.mjs";

const bar = process.argv[2] || "vinomad";
if (!KEEP_PORTS[bar]) {
  console.log(`unknown bar: ${bar}`);
  process.exit(1);
}
const browser = await attachBar(bar);
if (!browser) {
  console.log(`the ${bar} window is not open (port ${KEEP_PORTS[bar]})`);
  process.exit(1);
}
const r = await openLogin(browser.contexts()[0], bar, { front: true });
console.log(
  r === "filled"
    ? `${bar}: e-mail and password filled; tick the check and click Log in`
    : `${bar}: ${r}`
);
process.exit(0);
