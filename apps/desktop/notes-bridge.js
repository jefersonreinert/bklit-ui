// Notes bridge: lets programs in the app's terminal (Claude Code, the TUI,
// the `notas` command) read and write the dashboard's notes.
//
// A tiny HTTP server on 127.0.0.1 (random port) takes POST /rpc {op, args}
// with a random per-launch token, and forwards it to a dashboard tab, whose
// preload runs it with the Notes page's own functions (so edits sync).
// The address and token go to terminal tabs as environment variables and to
// ~/.casabrasa/notes-bridge.json (for Claude Code sessions started elsewhere).
// Web pages can't use it: they don't know the token, and the server only
// answers requests that carry it (no CORS headers, so browsers can't read).

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { ipcMain } = require("electron");

const HOME = path.join(os.homedir(), ".casabrasa");
const INFO_FILE = path.join(HOME, "notes-bridge.json");
const MAX_BODY = 40 * 1024 * 1024; // base64 of a 25 MB file + JSON
const TIMEOUT = 120_000;
const OPS = new Set(["ping", "list", "get", "create", "update", "delete", "file", "attach", "transcribe"]);

let server = null;
let info = null; // { url, token }
const ready = new Set(); // webContents ids with the bridge registered
const wired = new Set(); // webContents ids we already listen to
const pending = new Map();
let seq = 0;

/**
 * @param {{ appOrigin: string, dashboardContents: () => Electron.WebContents[] }} opts
 */
function startNotesBridge({ appOrigin, dashboardContents }) {
  if (server) return info;
  const token = crypto.randomBytes(24).toString("hex");

  ipcMain.on("notes:ready", (event) => {
    if (!event.sender.getURL().startsWith(appOrigin)) return;
    const wc = event.sender;
    ready.add(wc.id);
    if (wired.has(wc.id)) return;
    wired.add(wc.id);
    wc.once("destroyed", () => {
      ready.delete(wc.id);
      wired.delete(wc.id);
    });
    wc.on("did-start-navigation", (e, _url, inPlace, isMainFrame) => {
      const main = e?.isMainFrame ?? isMainFrame;
      const sameDoc = e?.isSameDocument ?? inPlace;
      if (main && !sameDoc) ready.delete(wc.id);
    });
  });
  ipcMain.on("notes:res", (event, msg) => {
    const p = msg && pending.get(msg.id);
    if (!p || p.wc !== event.sender.id) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error || "Falhou"));
  });

  const target = () =>
    dashboardContents().find(
      (wc) => !wc.isDestroyed() && ready.has(wc.id) && wc.getURL().startsWith(appOrigin)
    );

  const call = (op, args) =>
    new Promise((resolve, reject) => {
      const wc = target();
      if (!wc) {
        reject(new Error("Nenhuma aba do painel aberta no app (abra o Casa Brasa e uma aba do painel)."));
        return;
      }
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("O painel não respondeu a tempo."));
      }, TIMEOUT);
      pending.set(id, { resolve, reject, timer, wc: wc.id });
      wc.send("notes:req", { id, op, args });
    });

  server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(body));
    };
    // Same-machine only, our token only; reject browser-originated requests
    const auth = req.headers.authorization || "";
    const given = Buffer.from(auth.replace(/^Bearer\s+/i, ""));
    const want = Buffer.from(token);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      return send(401, { error: "unauthorized" });
    }
    if (req.headers.origin) return send(403, { error: "forbidden" });
    if (req.method !== "POST" || req.url !== "/rpc") return send(404, { error: "not_found" });
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        send(413, { error: "too_large" });
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", async () => {
      if (res.writableEnded) return;
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return send(400, { error: "bad_json" });
      }
      if (!OPS.has(body?.op)) return send(400, { error: "unknown_op" });
      try {
        send(200, { ok: true, result: await call(body.op, body.args || {}) });
      } catch (err) {
        send(200, { ok: false, error: err.message });
      }
    });
  });

  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    info = { url: `http://127.0.0.1:${port}`, token };
    try {
      fs.mkdirSync(HOME, { recursive: true });
      fs.writeFileSync(INFO_FILE, JSON.stringify({ ...info, pid: process.pid }), { mode: 0o600 });
    } catch (err) {
      console.warn(`[notes-bridge] could not write ${INFO_FILE}: ${err.message}`);
    }
  });
  server.on("error", (err) => console.warn(`[notes-bridge] ${err.message}`));
  return null;
}

/** Variables for terminal processes (empty until the server is listening). */
function notesBridgeEnv() {
  return info ? { CASABRASA_NOTES_URL: info.url, CASABRASA_NOTES_TOKEN: info.token } : {};
}

function stopNotesBridge() {
  try {
    const saved = JSON.parse(fs.readFileSync(INFO_FILE, "utf8"));
    if (saved.pid === process.pid) fs.unlinkSync(INFO_FILE);
  } catch {
    // nothing to clean
  }
  server?.close();
  server = null;
  info = null;
}

module.exports = { startNotesBridge, notesBridgeEnv, stopNotesBridge, INFO_FILE };
