// Background removal for the app's photos, on this PC only.
//
//   POST http://127.0.0.1:7010/remove   X-Key: <vendor/key.txt>   body = image
//   -> transparent PNG
//
// Called by Convex (apps/dashboard/convex/media.ts, REMBG_URL and REMBG_KEY).
// Started by scripts/casa-brasa-local.ps1. One picture at a time, each in its
// own short process (cut.mjs), so nothing heavy stays in memory.

import { execFile } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.REMBG_PORT || 7010);
const MAX_BYTES = 25 * 1024 * 1024;
const KEY = Buffer.from(readFileSync(path.join(here, "vendor/key.txt"), "utf8").trim());

const allowed = (given) => {
  const k = Buffer.from(String(given ?? ""));
  return k.length === KEY.length && timingSafeEqual(k, KEY);
};

async function body(req) {
  const parts = [];
  let size = 0;
  for await (const p of req) {
    size += p.length;
    if (size > MAX_BYTES) {
      return null;
    }
    parts.push(p);
  }
  return Buffer.concat(parts);
}

async function cut(image) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rembg-"));
  try {
    const input = path.join(dir, "in");
    const output = path.join(dir, "out.png");
    await writeFile(input, image);
    await new Promise((ok, fail) => {
      execFile(
        process.execPath,
        [path.join(here, "cut.mjs"), input, output],
        { timeout: 75_000, windowsHide: true },
        (err, _out, stderr) =>
          err ? fail(new Error(String(stderr || err.message).slice(0, 500))) : ok()
      );
    });
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null);
  }
}

let queue = Promise.resolve();

http
  .createServer(async (req, res) => {
    const reply = (code, data, type = "text/plain") => {
      res.writeHead(code, { "Content-Type": type, Connection: "close" });
      res.end(data);
    };
    try {
      if (req.method === "GET" && req.url === "/health") {
        return reply(200, "ok");
      }
      if (req.method !== "POST" || req.url !== "/remove") {
        return reply(404, "not found");
      }
      if (!allowed(req.headers["x-key"])) {
        return reply(401, "wrong key");
      }
      const image = await body(req);
      if (!image) {
        return reply(413, "too big");
      }
      // Whoever gave up waiting is skipped
      let gone = false;
      res.on("close", () => {
        gone = !res.writableFinished;
      });
      const job = queue.then(() => (gone ? null : cut(image)));
      queue = job.catch(() => null);
      const t = Date.now();
      const png = await job;
      if (png) {
        console.log(`${new Date().toISOString()} ok ${image.length} -> ${png.length} bytes, ${Date.now() - t} ms`);
        reply(200, png, "image/png");
      }
    } catch (err) {
      console.error(new Date().toISOString(), err.message);
      if (!res.headersSent) {
        reply(500, "failed");
      }
    }
  })
  .listen(PORT, "127.0.0.1", () => console.log(`rembg on 127.0.0.1:${PORT}`));
