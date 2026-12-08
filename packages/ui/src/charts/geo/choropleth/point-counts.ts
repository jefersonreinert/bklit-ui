import type { ChoroplethFeature } from "./choropleth-context";

type Ring = readonly (readonly number[])[];
interface Shape {
  feature: number;
  /** [minLon, minLat, maxLon, maxLat] */
  box: [number, number, number, number];
  /** Outer ring first, then holes. */
  rings: Ring[];
}

function polygonsOf(f: ChoroplethFeature): Ring[][] {
  const g = f.geometry;
  if (g?.type === "Polygon") {
    return [g.coordinates as Ring[]];
  }
  if (g?.type === "MultiPolygon") {
    return g.coordinates as Ring[][];
  }
  return [];
}

function inRing(x: number, y: number, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]?.[0] ?? 0;
    const yi = ring[i]?.[1] ?? 0;
    const xj = ring[j]?.[0] ?? 0;
    const yj = ring[j]?.[1] ?? 0;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * How many [lon, lat] points fall in each feature (same order). Planar
 * ray casting with a bounding-box prefilter: fast enough for tens of
 * thousands of points (country borders at map scale).
 */
export function countPointsByFeature(
  features: readonly ChoroplethFeature[],
  points: readonly [number, number][]
): number[] {
  const shapes: Shape[] = [];
  features.forEach((f, feature) => {
    for (const rings of polygonsOf(f)) {
      const outer = rings[0];
      if (!outer || outer.length < 3) {
        continue;
      }
      let minX = 180;
      let minY = 90;
      let maxX = -180;
      let maxY = -90;
      for (const p of outer) {
        const x = p[0] ?? 0;
        const y = p[1] ?? 0;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      shapes.push({ feature, box: [minX, minY, maxX, maxY], rings });
    }
  });
  const counts = features.map(() => 0);
  for (const [x, y] of points) {
    for (const s of shapes) {
      const [a, b, c, d] = s.box;
      if (x < a || x > c || y < b || y > d) {
        continue;
      }
      const [outer, ...holes] = s.rings;
      if (outer && inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h))) {
        counts[s.feature] = (counts[s.feature] ?? 0) + 1;
        break;
      }
    }
  }
  return counts;
}
