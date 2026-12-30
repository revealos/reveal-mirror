export const CORE_VERSION = '0.1.0';

export {
  byTool,
  type Comparison,
  comparePeers,
  type Elsewhere,
  elsewhere,
  type Group,
} from './bench/compare.ts';
export * from './bench/contract.ts';
export * from './bench/impact.ts';
export * from './bench/metrics.ts';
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
  dated,
  isCorrection,
  liveCorrections,
  NAMED_ACTIVITIES,
  REASONS,
  timeMoved,
} from './corrections.ts';
export { type ClientFee, clientFees, stillCovers } from './fees.ts';
export {
  companyNumber,
  type Identity,
  legalForm,
  likeness,
  type Match,
  type MatchBasis,
  matchClients,
  nameKey,
  sameForm,
  sameName,
} from './identity.ts';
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
export type {
  Dated,
  FeeFact,
  FeePart,
  FeeSplitFact,
  LinkFact,
  MonthKey,
  PlanFact,
  RateFact,
  ServiceBasis,
  ServiceFact,
  ServiceId,
  ServiceLine,
  ServiceNameFact,
  SplitFault,
  SplitFee,
  Undated,
} from './plan.ts';
export {
  apportion,
  datedValue,
  inForce,
  isPlanFact,
  linkedTo,
  livePlan,
  nextChange,
  SERVICE_OF_TASK,
  SERVICE_SUGGESTED,
  SERVICES,
  splitFault,
  splitFee,
  withServices,
} from './plan.ts';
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
export type {
  ClientCue,
  Guess,
  Learned,
  Lesson,
  NoClient,
  NoTask,
  TaskCue,
} from './predict/learn.ts';
export { learnClients, learnTasks } from './predict/learn.ts';
export type {
  ConfirmTaskFact,
  FamilyAnswer,
  ForgetFact,
  LearningFact,
  Remembered,
  TaskRuleFact,
  TaskRules,
} from './predict/rules.ts';
export { forgottenAt, liveLearning, taskRules } from './predict/rules.ts';
export type { SmartGuess, TaskCentroids } from './predict/smart.ts';
export { guessTask, pageText } from './predict/smart.ts';
export type {
  ClientTerms,
  CostedCell,
  Dimension,
  Figures,
  Gap,
  GapReason,
  Known,
  Profit,
  ProfitCell,
  ProfitInput,
  ProfitRow,
  Released,
  Selection,
} from './profit.ts';
export {
  cellsIn,
  couldTurn,
  figures,
  GROUPED,
  groupServices,
  labourOf,
  nextStep,
  profit,
  released,
  rowsBy,
  unsplitPence,
  withParts,
  withPlaced,
} from './profit.ts';
export type { HostTool, HostToolId } from './providers/byhost.ts';
export { classifyHostTool, HOST_TOOLS } from './providers/byhost.ts';
export type { CompaniesHousePage } from './providers/companieshouse.ts';
export { COMPANIES_HOUSE_HOSTS, classifyCompaniesHouse } from './providers/companieshouse.ts';
export { FAMILIES, familyOf } from './providers/families.ts';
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
export type { MappedTask, Mapping, MappingList, MappingSet } from './providers/mappings.ts';
export { MAPPINGS, mappedTask, versionGiving } from './providers/mappings.ts';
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
export {
  A_YEAR,
  type AgreedValue,
  agreedValue,
  changeMonths,
  chargePence,
  type Discount,
  type Frequency,
  type PriceBasis,
  serviceName,
  type Term,
  type TermGap,
  type TermState,
  type TermValue,
  termsIn,
  termValue,
  type VatBasis,
} from './terms.ts';
export type { Span, TimelineOptions } from './timeline.ts';
export {
  buildIntervals,
  canonicalise,
  DEFAULT_TIMELINE_OPTIONS,
  timeElsewhere,
  withTask,
} from './timeline.ts';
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
  DONE_GRACE_MS,
  episodes,
  JOB_STATES,
  questionFor,
  quietTime,
} from './work.ts';
