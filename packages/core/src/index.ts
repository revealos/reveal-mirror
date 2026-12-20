export const CORE_VERSION = '0.1.0';

export { applyResolutions, normalise } from './normalise.ts';
export type { PageMap, ShapeNode } from './pagemap.ts';
export {
  matchPageMap,
  PAGE_MAP_THRESHOLD,
  shapeSignature,
  shapeSimilarity,
  shapeTokens,
} from './pagemap.ts';
export type {
  BaselineOptions,
  LabelledPage,
  Prediction,
  Predictor,
} from './predict/baseline.ts';
export { pickClient, trainBaseline } from './predict/baseline.ts';
export type { ExtractNode, ExtractOptions } from './predict/extract.ts';
export { extractFeatures } from './predict/extract.ts';
export type { Candidate, PageFeatures, Region, TaskLabel } from './predict/features.ts';
export { looksLikeOrg, routeTemplate, TASKS, uiLabel } from './predict/features.ts';
export type { PageLocation, XeroPage } from './providers/xero.ts';
export { classifyXero, XERO_HOSTS, xeroCodeFromNavHref } from './providers/xero.ts';
export type { ClientRate, Rollup } from './rollup.ts';
export {
  belowTarget,
  clientRates,
  effectiveHourly,
  MIN_MS_FOR_RATE,
  medianRate,
  rollup,
} from './rollup.ts';
export type { TimelineOptions } from './timeline.ts';
export { buildIntervals, canonicalise, DEFAULT_TIMELINE_OPTIONS } from './timeline.ts';
export type {
  Attribution,
  IdleState,
  Interval,
  LifecycleEvent,
  Observation,
  ProviderId,
  Resolution,
  Timestamp,
  WorkflowId,
} from './types.ts';
