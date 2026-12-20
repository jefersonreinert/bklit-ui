// Run with: electron scripts/make-icon.js  -> writes build/icon.png (256x256)
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadFile(path.join(__dirname, "..", "renderer", "icon-export.html"));
  const dataUrl = await win.webContents.executeJavaScript("exportIcon(256)");
  const out = path.join(__dirname, "..", "build", "icon.png");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log(`icon written: ${out}`);
  app.quit();
});
