// Removes the background of one picture, then exits (so the model's memory,
// about 1 GB, is only used while somebody waits for a picture).
//
//   node cut.mjs <input image> <output.png>
//
// Same model as the old VPS service (rembg, isnet-general-use).
// vendor/ is not in git: see README.md.

import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const ort = require(path.join(here, "vendor/node_modules/onnxruntime-node"));

/** sharp comes with the app (Next.js). */
function loadSharp() {
  const store = path.join(here, "../../node_modules/.pnpm");
  for (const d of readdirSync(store).filter((n) => n.startsWith("sharp@")).sort().reverse()) {
    const dir = path.join(store, d, "node_modules/sharp");
    if (existsSync(dir)) {
      return require(dir);
    }
  }
  throw new Error("sharp not found");
}
const sharp = loadSharp();

const SIZE = 1024;
const MAX_SIDE = 2400;
const [input, output] = process.argv.slice(2);

const photo = await sharp(input, { limitInputPixels: 60_000_000 })
  .rotate()
  .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
  .ensureAlpha()
  .toColourspace("srgb")
  .raw()
  .toBuffer({ resolveWithObject: true });
const { width, height } = photo.info;

// The model sees the picture on white (a transparent PNG has hidden colors)
const small = await sharp(photo.data, { raw: { width, height, channels: 4 } })
  .flatten({ background: "#ffffff" })
  .resize(SIZE, SIZE, { fit: "fill", kernel: "lanczos3" })
  .raw()
  .toBuffer();

const n = SIZE * SIZE;
const max = Math.max(1, small.reduce((a, b) => Math.max(a, b), 0));
const x = new Float32Array(3 * n);
for (let i = 0; i < n; i++) {
  for (let c = 0; c < 3; c++) {
    x[c * n + i] = small[i * 3 + c] / max - 0.5;
  }
}

const session = await ort.InferenceSession.create(
  path.join(here, "vendor/isnet-general-use.onnx"),
  { intraOpNumThreads: 4, enableCpuMemArena: false }
);
const out = await session.run({
  [session.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, SIZE, SIZE]),
});
const pred = out[session.outputNames[0]].data;
let lo = Number.POSITIVE_INFINITY;
let hi = Number.NEGATIVE_INFINITY;
for (let i = 0; i < n; i++) {
  lo = Math.min(lo, pred[i]);
  hi = Math.max(hi, pred[i]);
}
const mask = Buffer.alloc(n);
for (let i = 0; i < n; i++) {
  mask[i] = Math.round(((pred[i] - lo) / (hi - lo || 1)) * 255);
}
const alpha = await sharp(mask, { raw: { width: SIZE, height: SIZE, channels: 1 } })
  .resize(width, height, { fit: "fill", kernel: "lanczos3" })
  .toColourspace("b-w")
  .raw()
  .toBuffer();

let kept = 0;
for (let i = 0; i < width * height; i++) {
  const a = Math.min(photo.data[i * 4 + 3], alpha[i]);
  photo.data[i * 4 + 3] = a;
  kept += a > 127 ? 1 : 0;
}
if (kept < width * height * 0.002) {
  console.error("nothing found in the picture");
  process.exit(3);
}
await sharp(photo.data, { raw: { width, height, channels: 4 } })
  .png()
  .toFile(output);
