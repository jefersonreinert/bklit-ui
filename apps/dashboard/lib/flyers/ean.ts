import { normalizeGtin, validGtin } from "../inventory/gtin";

/** Bars of an EAN-13 / UPC-A / EAN-8 code ("1" = black), or null. */

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
const inv = (s: string) => [...s].map((c) => (c === "1" ? "0" : "1")).join("");
const code = (digit: string, set: string) => {
  const l = L[Number(digit)] as string;
  if (set === "L") {
    return l;
  }
  const r = inv(l);
  return set === "R" ? r : [...r].reverse().join("");
};

export function eanBars(input: string) {
  let d = normalizeGtin(input);
  if (d.length === 12) {
    d = `0${d}`;
  }
  if (!(validGtin(d) && (d.length === 13 || d.length === 8))) {
    return null;
  }
  const short = d.length === 8;
  const left = short ? d.slice(0, 4) : d.slice(1, 7);
  const right = short ? d.slice(4) : d.slice(7);
  const sets = short ? "LLLL" : (PARITY[Number(d[0])] as string);
  const bars = `101${[...left].map((c, i) => code(c, sets[i] as string)).join("")}01010${[...right].map((c) => code(c, "R")).join("")}101`;
  return { digits: d, bars };
}
