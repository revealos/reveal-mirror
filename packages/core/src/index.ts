export const CORE_VERSION = '0.1.0';

export type { ZoneParts } from './calendar.ts';
export {
  addDays,
  DEFAULT_ZONE,
  dayStart,
  daysApart,
  daysIn,
  isTimeZone,
  isWeekday,
  monthStart,
  weekday,
  weekStart,
  zoneFormat,
  zoneParts,
  zoneTime,
} from './calendar.ts';
export type {
  Activity,
  CellRef,
  CorrectedWork,
  Correction,
  ExcludeFact,
  LineSource,
  ManualFact,
  NamedActivity,
  Reason,
  ReasonFact,
  ReassignFact,
  SplitFact,
  WithdrawFact,
  WorkLine,
} from './corrections.ts';
export {
  correctedIntervals,
  correctedWork,
  correctionsIn,
  isCorrection,
  liveCorrections,
  NAMED_ACTIVITIES,
  REASONS,
} from './corrections.ts';
export type { WorkCell } from './ledger.ts';
export { totalBy, totalMs, workCells } from './ledger.ts';
export { applyResolutions, normalise } from './normalise.ts';
export type { PageMap, ShapeNode } from './pagemap.ts';
export {
  matchPageMap,
  PAGE_MAP_THRESHOLD,
  shapeSignature,
  shapeSimilarity,
  shapeTokens,
} from './pagemap.ts';
export {
  addDifference,
  addMark,
  type ClientTotals,
  clientMs,
  difference,
  emptyMonth,
  hasMark,
  isEmptyTotals,
  monthMs,
  type PracticeMonth,
  parseMonth,
  practiceCounts,
  practiceTotals,
} from './practice.ts';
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
export type { SmartGuess, TaskCentroids } from './predict/smart.ts';
export { guessTask, pageText } from './predict/smart.ts';
export type { HostTool, HostToolId } from './providers/byhost.ts';
export { classifyHostTool, HOST_TOOLS } from './providers/byhost.ts';
export type { CompaniesHousePage } from './providers/companieshouse.ts';
export { COMPANIES_HOUSE_HOSTS, classifyCompaniesHouse } from './providers/companieshouse.ts';
export type { FreeAgentPage } from './providers/freeagent.ts';
export { classifyFreeAgent, FREEAGENT_ORIGINS } from './providers/freeagent.ts';
export type { AppGroup } from './providers/groups.ts';
export {
  APP_GROUP_NAMES,
  APP_GROUP_NOTES,
  APP_GROUPS,
  GROUPS_ALLOWED_TOGETHER,
} from './providers/groups.ts';
export type { Provider, ProviderPage } from './providers/index.ts';
export {
  classifyPage,
  PROVIDERS,
  providerById,
  SMART_GROUPS,
  smartModeMayRead,
} from './providers/index.ts';
export type { PracticeToolPage } from './providers/practicetools.ts';
export type { QuickBooksPage } from './providers/quickbooks.ts';
export {
  classifyQuickBooks,
  QUICKBOOKS_COMPANY_COOKIE,
  QUICKBOOKS_HOSTS,
  quickBooksCompanyFromCookies,
  quickBooksCompanyId,
} from './providers/quickbooks.ts';
export type { PageRecord, RecordType } from './providers/records.ts';
export { RECORD_TYPES, recordFromPage } from './providers/records.ts';
export type { SagePage } from './providers/sage.ts';
export {
  classifySage,
  SAGE_HOSTS,
  sageBusinessId,
  sageBusinessIdFromHref,
  sageBusinessIdFromHrefs,
} from './providers/sage.ts';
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
  TaskSource,
  Timestamp,
  WorkflowId,
} from './types.ts';
export { RECORD_VERSION } from './types.ts';
export { VISIT_GAP_MS, VISIT_MIN_MS, visitsIn } from './visits.ts';
export type {
  DismissFact,
  Episode,
  Fact,
  JobState,
  Question,
  QuestionKind,
  QuestionOptions,
  StateFact,
  WaitFact,
  WorkOptions,
} from './work.ts';
export {
  clientSwitches,
  DEFAULT_QUESTION_OPTIONS,
  DEFAULT_WORK_OPTIONS,
  episodes,
  JOB_STATES,
  questionFor,
  quietTime,
} from './work.ts';
