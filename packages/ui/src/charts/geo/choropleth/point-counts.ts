import { geoContains } from "d3-geo";
import type { ChoroplethFeature } from "./choropleth-context";

/** How many [lon, lat] points fall in each feature (same order). */
export function countPointsByFeature(
  features: readonly ChoroplethFeature[],
  points: readonly [number, number][]
): number[] {
  return features.map((f) => {
    let n = 0;
    for (const p of points) {
      // biome-ignore lint/suspicious/noExplicitAny: d3-geo accepts any GeoJSON object
      if (geoContains(f as any, p)) {
        n++;
      }
    }
    return n;
  });
}
