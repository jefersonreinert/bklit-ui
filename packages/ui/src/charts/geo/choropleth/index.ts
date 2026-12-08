// Vendored from bklit/bklit-ui@8bcca81 (upstream choropleth with markers,
// dot grid, background, camera). Kept apart from ../ so the other charts
// keep their current helpers.
export {
  ChoroplethBackground,
  type ChoroplethBackgroundProps,
} from "./choropleth-background";
export {
  type ChoroplethCameraApi,
  type ChoroplethFocusView,
  type ChoroplethOverviewView,
  type ChoroplethPerspective,
  type ChoroplethViewSide,
  type ChoroplethZoomTransition,
  useChoroplethCamera,
} from "./choropleth-camera";
export { ChoroplethChart, type ChoroplethChartProps } from "./choropleth-chart";
export {
  type ChoroplethContextValue,
  type ChoroplethFeature,
  type ChoroplethFeatureProperties,
  type ChoroplethMarkerTooltipData,
  ChoroplethProvider,
  type ChoroplethTooltipData,
  choroplethCssVars,
  defaultChoroplethColors,
  type Margin,
  useChoropleth,
  useChoroplethZoom,
} from "./choropleth-context";
export {
  ChoroplethDotGrid,
  type ChoroplethDotGridProps,
  type ChoroplethDotLattice,
} from "./choropleth-dot-grid";
export {
  ChoroplethFeature as ChoroplethFeatureComponent,
  type ChoroplethFeatureProps,
} from "./choropleth-feature";
export {
  ChoroplethGraticule,
  type ChoroplethGraticuleProps,
} from "./choropleth-graticule";
export {
  ChoroplethMarker,
  type ChoroplethMarkerProps,
  type ChoroplethMarkerPulse,
  type ChoroplethMarkerShape,
} from "./choropleth-marker";
export {
  ChoroplethTooltip,
  type ChoroplethTooltipProps,
} from "./choropleth-tooltip";
export type { TransformMatrix } from "./choropleth-zoom-matrix";
export { fetchWorldData, useWorldDataStandalone } from "./use-world-data";
export { countPointsByFeature } from "./point-counts";
export { ChoroplethPoints, type ChoroplethPointsProps } from "./choropleth-points";
