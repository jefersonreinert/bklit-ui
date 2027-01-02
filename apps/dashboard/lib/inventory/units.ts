/**
 * Pure stock arithmetic shared by the server (convex/inv.ts) and the
 * screens: bottle weight → content, the total of a counted line, the
 * weighted average cost and how a quantity reads to people.
 */

export type InvUnit = "ml" | "g" | "un";

export interface BottleProfile {
  unit: InvUnit;
  /** Content of one container in the base unit (700 for a 70 cl bottle). */
  size: number;
  emptyG?: number;
  fullG?: number;
  abv?: number;
  /** The empty weight was calculated (emptyFromFull), not weighed. */
  emptyEst?: boolean;
}

const round = (n: number, step = 1000) => Math.round(n * step) / step;

/** OIML R 22: density (kg/m³) of water + ethanol at 20 °C, by mass fraction. */
const OIML_20C = [
  998.201_23, -192.976_949_5, 389.123_895_8, -1668.103_923, 13_522.154_41,
  -88_292.783_88, 306_287.4042, -613_838.1234, 747_017.2998, -547_846.1354,
  223_446.0334, -39_032.854_26,
];
const massDensity = (w: number) =>
  OIML_20C.reduceRight((sum, a) => sum * w + a, 0);
const ETHANOL = massDensity(1);

/** Grams each g/l of sugar adds to one litre (it takes the place of water). */
const SUGAR_GAIN = 0.38;

/**
 * Density (g/ml, 20 °C) of a drink from its alcohol by volume, with the
 * official OIML alcohol table (40% → 0.948). `sugar` in g/l when known;
 * unknown sugar (liqueurs) makes the real one higher, so a result that
 * uses the density is marked as estimated.
 */
export function densityOf(abv = 0, sugar = 0) {
  const a = Math.min(100, Math.max(0, abv)) / 100;
  // The table is by mass: find the mass fraction with this volume fraction
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if ((mid * massDensity(mid)) / ETHANOL < a) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (massDensity((lo + hi) / 2) + SUGAR_GAIN * Math.max(0, sugar)) / 1000;
}

/**
 * Empty weight (g, with cap) calculated from the full one: full − content
 * × density. Good to a few grams (filling and glass vary), so it stands in
 * only until someone weighs the empty bottle. Null without a full weight,
 * the alcohol, or when the result makes no sense.
 */
export function emptyFromFull(p: BottleProfile, sugar = 0): number | null {
  if (p.unit !== "ml" || !p.fullG || p.abv === undefined) {
    return null;
  }
  const g = Math.round(p.fullG - p.size * densityOf(p.abv, sugar));
  return g > 0 ? g : null;
}

/**
 * Content (base unit) of an open bottle that weighs `weightG` grams.
 * With the empty and the full weight of this product it is exact
 * (no density needed), unless the empty one was calculated (estimated);
 * with only the empty weight it uses the density of its ABV (estimated).
 * Without an empty weight it cannot be weighed.
 */
export function contentOfWeight(
  weightG: number,
  p: BottleProfile
): { qty: number; estimated: boolean } | null {
  if (!(Number.isFinite(weightG) && weightG >= 0 && p.size > 0)) {
    return null;
  }
  const { emptyG, fullG } = p;
  if (emptyG === undefined || emptyG <= 0) {
    return null;
  }
  const clamp = (q: number) => round(Math.min(p.size, Math.max(0, q)));
  if (fullG !== undefined && fullG > emptyG) {
    return {
      qty: clamp(((weightG - emptyG) / (fullG - emptyG)) * p.size),
      estimated: p.emptyEst === true,
    };
  }
  if (p.unit === "g") {
    // Weighed goods: the net weight is the content
    return { qty: clamp(weightG - emptyG), estimated: false };
  }
  if (p.unit !== "ml") {
    return null;
  }
  return { qty: clamp((weightG - emptyG) / densityOf(p.abv)), estimated: true };
}

export interface CountInput {
  full: number;
  weights: number[];
  loose: number;
}

/**
 * Total of a counted line in the base unit: full containers × size, the
 * content of every weighed open bottle, and a loose quantity. Throws when
 * a weight cannot be converted (no bottle profile yet).
 */
export function countedQty(line: CountInput, p: BottleProfile) {
  if (line.full < 0 || line.loose < 0 || line.weights.some((w) => w < 0)) {
    throw new Error("NEGATIVE");
  }
  let qty = line.full * p.size + line.loose;
  let estimated = false;
  for (const w of line.weights) {
    const c = contentOfWeight(w, p);
    if (!c) {
      throw new Error("NO_PROFILE");
    }
    qty += c.qty;
    estimated ||= c.estimated;
  }
  return { qty: round(qty), estimated };
}

/** Weighted average cost after receiving `qty` at `unitCost`. */
export function averageCost(
  onHand: number,
  avgCost: number,
  qty: number,
  unitCost: number
) {
  const before = Math.max(0, onHand);
  const total = before + qty;
  if (qty <= 0 || total <= 0) {
    return avgCost;
  }
  return round((before * avgCost + qty * unitCost) / total, 1e6);
}

/** "2 garrafas + 350 ml" style reading of a quantity in the base unit. */
export function describeQty(qty: number, p: BottleProfile & { container: string }) {
  const unit = p.unit === "un" ? "un" : p.unit;
  if (p.unit === "un" || p.size <= 1) {
    return `${round(qty, 100)} ${unit}`;
  }
  const sign = qty < 0 ? "−" : "";
  const abs = Math.abs(qty);
  const whole = Math.floor(abs / p.size + 1e-9);
  const rest = round(abs - whole * p.size, 10);
  if (!whole) {
    return `${sign}${rest} ${unit}`;
  }
  const c = whole === 1 ? p.container : `${p.container}s`;
  return rest
    ? `${sign}${whole} ${c} + ${rest} ${unit}`
    : `${sign}${whole} ${c}`;
}

export const INV_CATEGORIES = [
  { value: "spirits", label: "Destilados" },
  { value: "liqueur", label: "Licores" },
  { value: "wine", label: "Vinhos" },
  { value: "sparkling", label: "Espumantes" },
  { value: "beer", label: "Cervejas" },
  { value: "soft", label: "Refrigerantes e águas" },
  { value: "mixer", label: "Mixers e xaropes" },
  { value: "produce", label: "Hortifrúti" },
  { value: "meat", label: "Carnes e peixes" },
  { value: "dairy", label: "Laticínios" },
  { value: "dry", label: "Mercearia" },
  { value: "cleaning", label: "Limpeza" },
  { value: "packaging", label: "Embalagens" },
  { value: "other", label: "Outros" },
] as const;

export const invCategoryLabel = (c: string) =>
  INV_CATEGORIES.find((x) => x.value === c)?.label ?? c;
