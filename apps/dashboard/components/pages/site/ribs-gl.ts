/**
 * The Ribs House in 3D, on The Brew's stage (brewery-gl.ts): one rack of
 * ribs travels from the board to the plate while its colour cooks and
 * its sauce goes on. Only steps the menu tells are shown.
 */

import {
  BEER,
  box,
  COPPER,
  cylinder,
  EDGE,
  FOAM,
  Geo,
  hex,
  hopCone,
  INK,
  INNER,
  type Kit,
  lathe,
  type Mat,
  mix,
  move,
  mul,
  norm,
  type Opening,
  type P2,
  PAPER,
  pipe,
  ring,
  round,
  size,
  smooth,
  type State,
  STEEL,
  type Story,
  turn,
  type V3,
  WOOD,
} from "./brewery-gl";
import { createPig } from "./pig-gl";

const BONE = hex("#efe2c8");
const BOARD = hex("#a57c58");
const FRY = hex("#e9b84e");
/** The five sauces of the 12-hour ribs: BBQ, Honey Mustard, Buffalo, Bell Pepper, Inferno. */
const SAUCES = ["#5a2013", "#d9a02b", "#d2542a", "#c2372a", "#8f1414"].map(hex);
const BBQ = hex("#7a2a12");

const BONES = 10;
const LONG = 2.4;

/** The top of the rack at a place along it (-1 to 1): arched, thinner at the ends. */
const arch = (u: number) => 0.15 * (1 - u * u);
const half = (u: number) => (0.56 - 0.1 * u + 0.025 * Math.sin(u * 7)) * (1 - Math.abs(u) ** 16) ** 0.5;

/** The meat: a slab that swells over each bone. */
function rackMeat() {
  const g = new Geo();
  const rows = 120;
  const cols = 28;
  const pow = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;
  const at = (u: number, a: number): V3 => {
    const w = half(u) * (1 + 0.03 * Math.cos(u * BONES * Math.PI));
    const bump = 1 + 0.34 * Math.cos(u * BONES * Math.PI);
    const z = w * pow(Math.cos(a), 0.7);
    const thick = 0.085 * bump * (1 - Math.abs(u) ** 16) ** 0.5;
    return [(u * LONG) / 2, thick * pow(Math.sin(a), 0.8) + arch(u) + 0.16 * (1 - (z / 0.56) ** 2), z];
  };
  const ids = Array.from({ length: rows + 1 }, (_, r) =>
    Array.from({ length: cols + 1 }, (_, c) => {
      const u = mix(-0.9995, 0.9995, r / rows);
      const a = (c / cols) * Math.PI * 2;
      const [p, q, s, t] = [at(Math.min(0.9999, u + 0.004), a), at(Math.max(-0.9999, u - 0.004), a), at(u, a + 0.05), at(u, a - 0.05)];
      const [x, y] = [p.map((v, i) => v - (q[i] ?? 0)), s.map((v, i) => v - (t[i] ?? 0))] as [V3, V3];
      const n = norm([y[1] * x[2] - y[2] * x[1], y[2] * x[0] - y[0] * x[2], y[0] * x[1] - y[1] * x[0]]);
      return g.vert(at(u, a), n, u, c / cols);
    })
  );
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [a, b] = [ids[r], ids[r + 1]] as [number[], number[]];
      g.quad(a[c] as number, a[c + 1] as number, b[c + 1] as number, b[c] as number);
    }
  }
  return g;
}

/** The cut ends of the bones, just showing on both sides. */
function rackBones() {
  const g = new Geo();
  const rod = lathe(round([[0, 0], [0.05, 0.01], [0.05, 0.16], [0.056, 0.2], [0, 0.215]], 2));
  for (let k = 0; k < BONES - 1; k++) {
    const u = ((k + 1) / BONES) * 2 - 1;
    for (const s of [1, -1]) {
      const base = g.v.length / 8;
      for (let i = 0; i < rod.v.length; i += 8) {
        const [x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0, a = 0, b = 0] = rod.v.slice(i, i + 8);
        g.vert([x + (u * LONG) / 2, z * 0.8 + arch(u) - 0.01, s * (y + half(u) - 0.15 + 0.025 * Math.sin(k * 2.3 + s))], [nx, nz, ny * s], a, b);
      }
      g.i.push(...rod.i.map((n) => n + base));
    }
  }
  return g;
}

/* --------------------------------- the line -------------------------------- */

/** Where the rack rests at each station, how it leans, and its way out. */
const RESTS: { at: V3; lean: number; out: "up" | "front" }[] = [
  { at: [0, 1.32, 0], lean: 0.1, out: "up" },
  { at: [5.6, 1.45, 0.05], lean: 1.25, out: "up" },
  { at: [11.4, 1.72, 0], lean: 0.12, out: "front" },
  { at: [17, 1.32, -0.3], lean: 0.1, out: "up" },
  { at: [22.4, 1.34, 0], lean: 0.1, out: "up" },
];

/** The rack on its way: out of one station, across, into the next. */
function travel(step: number): Mat {
  const n = Math.min(RESTS.length - 1, Math.max(0, Math.floor(step) - 1));
  const [a, b] = [RESTS[n], RESTS[Math.min(RESTS.length - 1, n + 1)]] as [(typeof RESTS)[0], (typeof RESTS)[0]];
  const p = Math.min(1, Math.max(0, (step - 1 - n - 0.15) / 0.7));
  const first = smooth(0, 0.2, p);
  const second = smooth(0.15, 0.35, p);
  const last = 1 - smooth(0.8, 1, p);
  const before = 1 - smooth(0.65, 0.85, p);
  const lift = Math.min(a.out === "up" ? first : second, b.out === "up" ? last : before);
  const front = Math.min(a.out === "up" ? second : first, b.out === "up" ? before : last);
  const k = smooth(0.3, 0.7, p);
  return mul(move(mix(a.at[0], b.at[0], k), mix(a.at[1], b.at[1], k) + lift * 1.35, mix(a.at[2], b.at[2], k) + front * 1.9), turn("x", mix(a.lean, b.lean, k)));
}

function smokehouse({ add, legs, line, emitters }: Kit) {
  const meat = rackMeat();
  const bones = rackBones();
  const rack = (m: (s: State) => Mat, cooked: (s: State) => number, sauce = BBQ) => {
    add(meat, "meat", sauce, m, { a: cooked });
    add(bones, "matte", BONE, m);
  };
  /** A wooden counter with planks in front. */
  const counter = (x: number, w: number, d = 1.7) => {
    add(box(w + 0.2, 0.08, d + 0.2), "matte", hex("#8f6b50"), move(x, 1.1, 0));
    add(box(w, 1.06, d), "matte", WOOD, move(x, 0.53, 0));
    const planks = Math.round(w / 0.32);
    for (let k = 1; k < planks; k++) {
      add(box(0.02, 1, 0.01), "matte", EDGE, move(x - w / 2 + (k * w) / planks, 0.53, d / 2 + 0.005));
    }
  };
  const board = (x: number, z: number) => {
    add(box(2.8, 0.08, 1.2), "matte", BOARD, move(x, 1.18, z));
    add(box(0.5, 0.08, 0.26), "matte", BOARD, move(x + 1.6, 1.18, z));
  };

  /* The rack that makes the trip, and one resting at each stop in the wide view */
  rack(
    (s) => travel(s.step),
    (s) => 0.12 * smooth(1.6, 2.1, s.step) + 0.88 * smooth(2.45, 3.15, s.step) + smooth(3.6, 4.15, s.step)
  );
  RESTS.forEach(({ at, lean }, n) => {
    if (n > 0) {
      rack((s) => size(mul(move(...at), turn("x", lean)), Math.max(0.0001, s.whole)), () => [0, 0.12, 1, 1.7, 2][n] ?? 0);
    }
  });

  /* 1. The board */
  counter(0, 3.2);
  board(0, 0);

  /* 2. The beer bath: a keg fills a glass tank */
  add(lathe(round([[0, 0.05], [0.46, 0.05], [0.5, 0.2], [0.5, 1.25], [0.42, 1.42], [0, 1.46]], 1)), "metal", STEEL, move(3.15, 0, -0.35));
  for (const y of [0.45, 1.02]) {
    add(pipe(ring(0.51, y), 0.03, true), "metal", COPPER, move(3.15, 0, -0.35));
  }
  line([[3.15, 1.45, -0.35], [3.15, 3.1, -0.35], [4.75, 3.1, -0.35], [4.75, 2.5, -0.35]], BEER, 2);
  // Full by the time the rack is in
  const level = (s: State) => mix(0.86, 2.12, Math.max(s.whole, smooth(1.5, 1.95, s.step)));
  add(box(3.1, 0.1, 1.5), "metal", STEEL, move(5.6, 0.78, 0));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as P2[]) {
    add(box(0.06, 1.5, 0.06), "metal", STEEL, move(5.6 + x * 1.52, 1.55, z * 0.72));
    add(cylinder(0.06, 0.75), "metal", STEEL, move(5.6 + x * 1.4, 0, z * 0.6));
  }
  for (const z of [-0.72, 0.72]) {
    add(box(3.1, 0.06, 0.06), "metal", COPPER, move(5.6, 2.3, z));
  }
  for (const x of [-1.52, 1.52]) {
    add(box(0.06, 0.06, 1.5), "metal", COPPER, move(5.6 + x, 2.3, 0));
  }
  add(box(2.98, 1.4, 1.38), "bath", BEER, move(5.6, 1.54, 0), { clip: level });
  add(box(2.98, 0.012, 1.38), "bath", hex("#ffd98a"), (s) => move(5.6, level(s), 0));
  add(box(3.02, 1.46, 1.42), "glass", STEEL, move(5.6, 1.56, 0));
  emitters.push({ mode: 0, from: [4.75, 2.5, -0.35], to: [4.75, 1.9, -0.35], spread: [0.04, 0.02, 0.04], color: BEER, size: 0.075, rate: 1.4, alpha: 1, count: 60, on: (s) => s.fill(2) });

  /* 3. The oven: open front, embers below, a clock that turns twelve hours */
  const X = 11.4;
  add(box(0.1, 3, 1.7), "metal", INNER, move(X - 1.6, 2.05, 0));
  add(box(0.1, 3, 1.7), "metal", INNER, move(X + 1.6, 2.05, 0));
  add(box(3.3, 3, 0.1), "metal", [0.42, 0.38, 0.35], move(X, 2.05, -0.82));
  add(box(3.4, 0.12, 1.8), "metal", STEEL, move(X, 3.6, 0));
  add(box(3.4, 0.12, 1.8), "metal", STEEL, move(X, 0.52, 0));
  for (const x of [-1.62, 1.62]) {
    add(box(0.1, 3, 0.06), "metal", COPPER, move(X + x, 2.05, 0.87));
  }
  legs(X, 1.45, 0.48);
  // The door, folded right back
  add(box(1.5, 2.9, 0.08), "metal", STEEL, move(X - 2.45, 2.05, 0.8));
  add(box(0.06, 1, 0.1), "metal", COPPER, move(X - 3.05, 2.05, 0.9));
  add(box(3, 0.2, 1.5), "metal", INNER, move(X, 0.68, 0));
  add(box(2.9, 0.06, 1.4), "ember", COPPER, move(X, 0.8, 0), { a: (s) => 0.25 + 0.75 * s.fill(3) });
  for (const y of [1.6, 2.6]) {
    for (let k = 0; k < 15; k++) {
      add(box(0.025, 0.025, 1.5), "metal", STEEL, move(X - 1.4 + k * 0.2, y, 0));
    }
    add(box(3.1, 0.04, 0.04), "metal", STEEL, move(X, y, 0.74));
  }
  rack(() => mul(move(X, 2.72, 0), turn("x", 0.12)), (s) => mix(0.35, 1, s.fill(3)));
  add(cylinder(0.2, 1), "metal", STEEL, move(X + 1.1, 3.66, -0.3));
  add(lathe([[0.32, 0], [0, 0.18]]), "metal", COPPER, move(X + 1.1, 4.72, -0.3));
  const face = (z: number) => mul(move(X - 0.5, 4.28, z), turn("x", Math.PI / 2));
  add(cylinder(0.62, 0.14), "metal", COPPER, face(0.3));
  add(cylinder(0.55, 0.02), "matte", FOAM, face(0.44));
  for (let k = 0; k < 12; k++) {
    add(box(k % 3 ? 0.02 : 0.04, k % 3 ? 0.07 : 0.12, 0.01), "matte", EDGE, mul(mul(move(X - 0.5, 4.28, 0.47), turn("z", (k * Math.PI) / 6)), move(0, 0.45, 0)));
  }
  const hand = (turns: number, long: number) => (s: State) => mul(mul(move(X - 0.5, 4.28, 0.485), turn("z", -Math.PI * 2 * turns * s.fill(3))), move(0, long / 2, 0));
  add(box(0.05, 0.3, 0.015), "matte", INK, hand(1, 0.3));
  add(box(0.025, 0.44, 0.015), "matte", BBQ, hand(12, 0.44));
  emitters.push(
    { mode: 1, from: [X, 0.95, 0.2], to: [X, 3.3, 0.3], spread: [1.1, 0.1, 0.4], color: [1, 0.97, 0.92], size: 0.5, rate: 0.16, alpha: 0.2, count: 34, on: (s) => s.fill(3) },
    { mode: 1, from: [X + 1.1, 4.85, -0.3], to: [X + 1.5, 6.2, -0.3], spread: [0.2, 0.1, 0.2], color: [1, 1, 1], size: 0.55, rate: 0.22, alpha: 0.5, count: 34, on: (s) => s.fill(3) }
  );

  /* 4. The sauces */
  counter(17, 3.6, 2.1);
  board(17, -0.3);
  SAUCES.forEach((c, k) => {
    const at = move(17 - 1.32 + k * 0.66, 1.14, 0.78);
    add(lathe(round([[0, 0.02], [0.15, 0.02], [0.24, 0.1], [0.27, 0.24], [0.24, 0.24], [0.2, 0.12]], 1)), "matte", FOAM, at);
    add(lathe([[0.235, 0.19], [0, 0.2]]), "meat", c, at, { a: 2 });
  });
  const ladle = (s: State) => mul(move(17.15 + Math.sin(s.t * 0.7) * 0.02, 2.5, -0.25), turn("z", 0.35));
  add(lathe(round([[0, 0], [0.17, 0.03], [0.25, 0.16], [0.26, 0.24]], 2)), "metal", STEEL, ladle);
  add(pipe([[0.24, 0.2, 0], [0.62, 0.7, -0.05], [0.7, 1.5, -0.1]], 0.03), "metal", STEEL, ladle);
  emitters.push({ mode: 0, from: [16.95, 2.58, -0.25], to: [16.93, 1.6, -0.25], spread: [0.05, 0.02, 0.05], color: BBQ, size: 0.075, rate: 1.1, alpha: 1, count: 80, on: (s) => s.fill(4) });

  /* 5. The plate, with fries and a house beer */
  counter(22.4, 5, 2);
  add(lathe(round([[0, 0.02], [0.95, 0.02], [1.42, 0.12], [1.45, 0.14], [1.4, 0.15], [0.95, 0.06], [0, 0.06]], 1)), "matte", hex("#fbf7ec"), move(22.4, 1.14, 0));
  add(lathe([[0.2, 0], [0.27, 0.42], [0.25, 0.42], [0.18, 0.02]]), "metal", COPPER, move(24.25, 1.14, 0.1));
  for (let k = 0; k < 26; k++) {
    const a = k * 2.399;
    const r = 0.05 + 0.13 * Math.sqrt(k / 26);
    const lean = mul(turn("y", a), turn("x", 0.12 + r * 1.3));
    add(box(0.045, 0.52 + (k % 5) * 0.05, 0.045), "matte", k % 3 ? FRY : hex("#d99f35"), mul(move(24.25 + Math.sin(a) * r, 1.52, 0.1 + Math.cos(a) * r), lean));
  }
  const poured = (s: State) => mix(1.2, 1.94, s.fill(5));
  add(lathe([[0, 0.04], [0.285, 0.04], [0.383, 0.95]]), "pint", BEER, move(20.55, 1.165, 0.1), { clip: poured, a: 0.5 });
  add(lathe(round([[1, -0.12], [1.015, -0.05], [1.015, 0.05], [0.95, 0.14], [0.6, 0.21], [0, 0.22]], 3)), "foam", FOAM, (s) => {
    const y = poured(s);
    const m = move(20.55, y, 0.1);
    m[0] = 0.285 + ((y - 1.205) / 0.91) * 0.098;
    m[10] = m[0];
    m[5] = s.fill(5) * 0.95 + 0.01;
    return m;
  });
  add(lathe([[0.29, 0], [0.31, 0.06], [0.41, 0.98]]), "tumbler", STEEL, move(20.55, 1.165, 0.1));
  add(pipe(ring(0.41, 0.98), 0.012, true), "glass", STEEL, move(20.55, 1.165, 0.1));
  emitters.push({ mode: 1, from: [22.4, 1.65, 0], to: [22.4, 2.7, 0], spread: [0.8, 0.1, 0.25], color: [1, 1, 1], size: 0.4, rate: 0.2, alpha: 0.28, count: 24, on: (s) => s.fill(5) });
}

export const RIBS: Story = {
  shots: [
    { t: [11.4, 1.2, 0], d: 31, yaw: -0.16, pitch: 0.17, w: 0 },
    { t: [0, 1.35, 0], d: 8.2, yaw: 0.28, pitch: 0.46, w: 3.1 },
    { t: [5.2, 1.75, 0], d: 9.6, yaw: -0.24, pitch: 0.18, w: 3.6 },
    { t: [11.4, 2.5, 0], d: 12.5, yaw: 0.22, pitch: 0.14, w: 3.9 },
    { t: [17, 1.55, 0.1], d: 8.8, yaw: -0.22, pitch: 0.42, w: 3.4 },
    { t: [22.4, 1.45, 0], d: 9.8, yaw: 0.16, pitch: 0.42, w: 4.6 },
  ],
  labels: [
    { step: 1, at: [0.7, 1.55, 0.1], text: "A full rack" },
    { step: 1, at: [0.24, 1.42, 0.62], text: "On the bone" },
    { step: 2, at: [3.95, 3.1, -0.3], text: "House beer" },
    { step: 2, at: [6.4, 1.75, 0.3], text: "Marinating" },
    { step: 3, at: [11.3, 4.55, 0.5], text: "12 hours" },
    { step: 3, at: [12.4, 0.85, 0.6], text: "Slow, steady heat" },
    { step: 4, at: [16.95, 2.1, -0.25], text: "Sauce goes on" },
    { step: 4, at: [18.32, 1.38, 0.78], text: "Five to choose from" },
    { step: 5, at: [24.3, 1.95, 0.1], text: "Fries" },
    { step: 5, at: [20.55, 2.2, 0.1], text: "House beer" },
  ],
  shadows: [
    [0, 0, 1.8, 1],
    [3.15, -0.35, 0.6, 0.9],
    [5.6, 0, 1.7, 1],
    [11.4, 0, 1.9, 1],
    [8.95, 0.6, 0.8, 0.5],
    [17, 0, 2, 1],
    [21.4, 0, 1.8, 1],
    [23.4, 0, 1.8, 1],
  ],
  span: 29,
  build: smokehouse,
};

/* -------------------------------- the opening ------------------------------ */

/** A chilli: a long cone, bent. */
function chilli() {
  const g = lathe(round([[0.02, 0.42], [0.13, 0.36], [0.13, 0.12], [0.08, -0.22], [0, -0.5]], 3));
  for (let i = 0; i < g.v.length; i += 8) {
    const y = g.v[i + 1] ?? 0;
    g.v[i] = (g.v[i] ?? 0) + (0.4 - y) ** 2 * 0.3;
  }
  return g;
}

/** The pig, with bones, chillies and hops around it. */
export const RIBS_OPENING: Opening = {
  places: [
    [-2.3, 2.75, -0.2, 0.32, 0.5],
    [2.3, 2.7, -0.2, 0.34, -0.5],
    [-3.95, 3.2, -0.2, 0.4, -0.4],
    [4, 3.35, -0.2, 0.38, 0.6],
    [-4.4, 4.5, -0.3, 0.36, 0.7],
    [4.45, 4.55, -0.3, 0.4, -0.5],
    [-3.3, 3.75, -0.2, 0.28, -0.7],
    [3.25, 3.9, -0.2, 0.3, 0.5],
  ],
  big: ({ upload, draw }) => {
    const bone = upload(lathe(round([[0, -0.5], [0.11, -0.47], [0.13, -0.38], [0.06, -0.28], [0.052, 0], [0.06, 0.28], [0.13, 0.38], [0.11, 0.47], [0, 0.5]], 2)));
    const pepper = upload(chilli());
    const stem = upload(pipe([[0, 0.38, 0], [-0.01, 0.52, 0], [-0.08, 0.64, 0.02]], 0.025));
    const hop = upload(hopCone());
    return (n, at) => {
      if (n % 3 === 0) {
        draw(bone, "grain", PAPER, at);
      } else if (n % 3 === 1) {
        draw(pepper, "grain", PAPER, at);
        draw(stem, "matte", INK, at);
      } else {
        draw(hop, "leaf", PAPER, at);
        draw(stem, "matte", INK, at);
      }
    };
  },
  // Peppercorns
  small: () => lathe(round([[0, -0.06], [0.06, -0.06], [0.07, 0.02], [0.05, 0.07], [0, 0.07]], 2)),
  smalls: 7,
  frame: [
    [0.53, 0.94],
    [0.4, 0.66],
  ],
  middle: createPig,
};
