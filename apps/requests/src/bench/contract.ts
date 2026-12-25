/**
 * What a practice that chooses to take part exchanges with the comparison service, and what the
 * service publishes. Everything here is a fixed list, a rounded number or a month: there is no
 * field that could hold a name, a client, an address, a note or a time of day.
 *
 * This file imports nothing, because the service keeps an identical copy of it. A test compares
 * the two.
 */

/** Raised when what is agreed to changes, so that nobody's earlier agreement covers something new. */
export const CONSENT_VERSION = 1;

export const PURPOSES = ['peer', 'outcome', 'correction'] as const;
export type Purpose = (typeof PURPOSES)[number];

/** Figures a practice can share, with their version. Only equal versions are ever compared. */
export const SHARED_METRICS = {
  'chasing_share@1': { min: 0, max: 100, step: 2.5, tree: 'practice' },
  'reconciliation_share@1': { min: 0, max: 100, step: 2.5, tree: 'practice' },
  'repeat_visits_per_client@1': { min: 0, max: 60, step: 0.5, tree: 'practice' },
  'minutes_per_client@1': { min: 0, max: 6000, step: 30, tree: 'practice' },
  'document_minutes_per_client@1': { min: 0, max: 3000, step: 30, tree: 'tool' },
} as const;
export type SharedMetric = keyof typeof SHARED_METRICS;

export const SERVICE_MIXES = ['bookkeeping', 'accounts_tax', 'both'] as const;
export const PRACTICE_SIZES = ['1', '2-5', '6-15', '16+'] as const;
export const DOCUMENT_VOLUMES = ['under_500', '500-2000', 'over_2000'] as const;
/** Applications that read bills and receipts, by their names in Mirror's list. */
export const CAPTURE_TOOLS = [
  'dext',
  'hubdoc',
  'apron',
  'autoentry',
  'briefcase',
  'lightyear',
  'wellybox',
  'getmyinvoices',
  'datamolino',
  'receipt_bot',
  'otto',
  'reveal',
] as const;
/** Applications a software change can name: those above, the ledgers and practice management. */
export const CHANGE_TOOLS = [
  ...CAPTURE_TOOLS,
  'xero',
  'quickbooks',
  'sage',
  'freeagent',
  'zoho_books',
  'freshbooks',
  'kashflow',
  'xpm',
  'karbon',
  'senta',
  'brightmanager',
  'engager',
  'pixie',
  'sodium',
  'taxdome',
  'glide',
  'fyi',
  'content_snare',
] as const;
export type CaptureTool = (typeof CAPTURE_TOOLS)[number];
export type ChangeTool = (typeof CHANGE_TOOLS)[number];

/** What the owner says about the practice. Nothing here is worked out from anyone's browsing. */
export interface Traits {
  mix: (typeof SERVICE_MIXES)[number];
  size: (typeof PRACTICE_SIZES)[number];
  /** Bills and receipts a month, as the owner puts it. */
  volume?: (typeof DOCUMENT_VOLUMES)[number];
  /** The one application the practice reads bills with, `several`, or `none`. */
  capture?: CaptureTool | 'several' | 'none';
}

export interface PeerBody {
  v: 1;
  traits: Traits;
  /** A figure that could not be measured, or is not known well enough, is left out. */
  values: Partial<Record<SharedMetric, number>>;
}

export const CHANGE_TYPES = [
  'process',
  'onboarding',
  'request_cadence',
  'fee',
  'staffing',
  'software_added',
  'software_replaced',
  'software_removed',
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

export const OUTCOME_METRICS = [
  'chasing_share@1',
  'reconciliation_share@1',
  'repeat_visits_per_client@1',
  'minutes_per_client@1',
  /** Time over a whole job, whichever applications it was in. */
  'job_minutes@1',
] as const;
export type OutcomeMetric = (typeof OUTCOME_METRICS)[number];

export const UNUSABLE = [
  'coverage',
  'clients_changed',
  'workload',
  'overlap',
  'zero_baseline',
  'no_follow_up',
] as const;
export type Unusable = (typeof UNUSABLE)[number];

/** One kind of change in one half-year. The relative change is worked out inside the practice. */
export interface OutcomeBody {
  v: 1;
  change: ChangeType;
  metric: OutcomeMetric;
  mix: Traits['mix'];
  from?: ChangeTool;
  to?: ChangeTool;
  /** Percent, in steps of 5. Null when there was no usable result, and then `why` says so. */
  relative: number | null;
  why?: Unusable;
}

export const LEDGERS = ['xero', 'quickbooks', 'sage', 'freeagent'] as const;
export type Ledger = (typeof LEDGERS)[number];
/** Tasks a page can be recognised as, or `unsupported` where none of them fits. */
export const TASK_ANSWERS = [
  'bank_reconciliation',
  'transactions',
  'sales',
  'purchases',
  'reporting',
  'tax',
  'payroll',
  'contacts',
  'settings',
  'other',
] as const;
export type TaskAnswer = (typeof TASK_ANSWERS)[number];
/**
 * Kinds of page, each checked by hand and named here in words. A page that is none of them is
 * never mentioned.
 */
export const PAGE_FAMILIES = [
  'xero_home',
  'xero_files',
  'xero_projects',
  'xero_products',
  'quickbooks_home',
  'quickbooks_items',
  'quickbooks_projects',
  'quickbooks_attachments',
  'sage_home',
  'sage_products',
  'freeagent_files',
  'freeagent_projects',
  'freeagent_timeslips',
  'freeagent_dividends',
] as const;
export type FamilyId = (typeof PAGE_FAMILIES)[number];

export const CONFIDENCE_BANDS = ['address', 'high', 'low', 'none'] as const;
export const ANSWER_REASONS = ['confirmed', 'wrong', 'no_answer', 'unsupported'] as const;

/** How often one kind of page was given one task when Mirror had said another. Counts only. */
export interface CorrectionRow {
  provider: Ledger;
  family: FamilyId;
  /** The version of Mirror's mappings that made the suggestion. */
  mapping: number;
  suggested: TaskAnswer;
  confirmed: TaskAnswer;
  band: (typeof CONFIDENCE_BANDS)[number];
  reason: (typeof ANSWER_REASONS)[number];
  /** From LEAST_ANSWERS to MOST_ANSWERS. Fewer stay on the computer, and more count as the most. */
  n: number;
}
export const LEAST_ANSWERS = 3;
export const MOST_ANSWERS = 20;
const MOST_ROWS = 40;

export interface CorrectionBody {
  v: 1;
  rows: CorrectionRow[];
}

/** One figure set for one purpose and period. A later one replaces it. */
export type Contribution =
  | { purpose: 'peer'; period: string; body: PeerBody }
  | { purpose: 'outcome'; period: string; body: OutcomeBody }
  | { purpose: 'correction'; period: string; body: CorrectionBody };

/**
 * What Mirror can ask the service. `n` rises with every call, so an old one that arrives late can
 * never bring back something removed after it.
 */
export type Call =
  | { op: 'join'; invite: string; token: string }
  | ({ op: 'put'; token: string; n: number; consent: number } & Contribution)
  /** One part, or only what was sent for one period of it, or for one kind of change in that. */
  | {
      op: 'drop';
      token: string;
      n: number;
      purpose: Purpose;
      period?: string;
      change?: ChangeType;
    }
  /** The invite as well while its join is unanswered, so that a join arriving later is refused. */
  | { op: 'leave'; token: string; invite?: string };

/** The rules a release was made under. They are written into it and checked when it is read. */
export const RELEASE_RULES = {
  /** Different practices a published figure needs. */
  leastPractices: 20,
  /** Different practices the middle half needs. */
  leastForMiddle: 50,
  /** Different values a published figure needs, so that it does not say what everyone sent. */
  leastValues: 3,
} as const;

export const SAMPLE_BANDS = ['20-49', '50-99', '100+'] as const;
export type SampleBand = (typeof SAMPLE_BANDS)[number];

export type ReleaseKind = 'peer' | 'outcome';

export interface Cell {
  metric: SharedMetric | OutcomeMetric;
  /** The group, broadest part first. Each part is from one of the lists above. */
  path: string[];
  practices: SampleBand;
  median: number;
  /** The middle half, from 50 practices up. */
  middle?: [number, number];
  /** For outcomes from 50 practices up: the share with no usable result, to the nearest 10%. */
  unusable?: number;
}

/** A frozen set of summaries. The same file goes to everyone who asks. */
export interface Release {
  v: 1;
  kind: ReleaseKind;
  period: string;
  /** The day it was made: "2027-02-16". */
  built: string;
  rules: { leastPractices: number; leastForMiddle: number; leastValues: number };
  cells: Cell[];
}

// ---- Reading what arrives. Anything unexpected makes the whole of it invalid.

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
export const isToken = (v: unknown): v is string => typeof v === 'string' && TOKEN.test(v);
export const isInvite = isToken;

const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;
const HALF = /^20\d{2}-H[12]$/;
const DAY = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isPeriod = (purpose: Purpose, v: unknown): v is string =>
  typeof v === 'string' && (purpose === 'outcome' ? HALF : MONTH).test(v);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
/** An object with these fields, perhaps some of those, and no other. */
function fields(v: unknown, needed: readonly string[], maybe: readonly string[] = []) {
  if (!isObject(v)) return null;
  const keys = Object.keys(v);
  return needed.every((k) => Object.hasOwn(v, k)) &&
    keys.every((k) => needed.includes(k) || maybe.includes(k))
    ? v
    : null;
}
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);
const whole = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const onGrid = (v: unknown, min: number, max: number, step: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && Number.isInteger(v / step);

export const isSharedMetric = (v: unknown): v is SharedMetric =>
  typeof v === 'string' && Object.hasOwn(SHARED_METRICS, v);

/** A figure rounded and bounded as it would be sent. */
export function toGrid(metric: SharedMetric, value: number): number {
  const { min, max, step } = SHARED_METRICS[metric];
  return Math.min(max, Math.max(min, Math.round(value / step) * step));
}

export const RELATIVE = { min: -100, max: 200, step: 5 } as const;
export const relativeToGrid = (percent: number): number =>
  // Adding zero turns minus zero into zero.
  Math.min(RELATIVE.max, Math.max(RELATIVE.min, Math.round(percent / RELATIVE.step) * 5)) + 0;

function isTraits(v: unknown): v is Traits {
  const t = fields(v, ['mix', 'size'], ['volume', 'capture']);
  return (
    t !== null &&
    oneOf(SERVICE_MIXES, t.mix) &&
    oneOf(PRACTICE_SIZES, t.size) &&
    (t.volume === undefined || oneOf(DOCUMENT_VOLUMES, t.volume)) &&
    (t.capture === undefined ||
      oneOf(CAPTURE_TOOLS, t.capture) ||
      t.capture === 'several' ||
      t.capture === 'none')
  );
}

function isPeerBody(v: unknown): v is PeerBody {
  const b = fields(v, ['v', 'traits', 'values']);
  if (b?.v !== 1 || !isTraits(b.traits) || !isObject(b.values)) return false;
  const values = Object.entries(b.values);
  return (
    values.length > 0 &&
    values.every(([id, value]) => {
      if (!isSharedMetric(id)) return false;
      const { min, max, step } = SHARED_METRICS[id];
      return onGrid(value, min, max, step);
    })
  );
}

function isOutcomeBody(v: unknown): v is OutcomeBody {
  const b = fields(v, ['v', 'change', 'metric', 'mix', 'relative'], ['from', 'to', 'why']);
  if (
    b?.v !== 1 ||
    !oneOf(CHANGE_TYPES, b.change) ||
    !oneOf(OUTCOME_METRICS, b.metric) ||
    !oneOf(SERVICE_MIXES, b.mix)
  )
    return false;
  const software = b.change.startsWith('software_');
  if (!software && (b.from !== undefined || b.to !== undefined)) return false;
  for (const tool of [b.from, b.to])
    if (tool !== undefined && !oneOf(CHANGE_TOOLS, tool)) return false;
  return b.relative === null
    ? oneOf(UNUSABLE, b.why)
    : b.why === undefined && onGrid(b.relative, RELATIVE.min, RELATIVE.max, RELATIVE.step);
}

/** The ledger a kind of page belongs to: the first word of its name. */
export const ledgerOf = (family: FamilyId): Ledger => family.split('_')[0] as Ledger;

function isCorrectionRow(v: unknown): v is CorrectionRow {
  const r = fields(v, [
    'provider',
    'family',
    'mapping',
    'suggested',
    'confirmed',
    'band',
    'reason',
    'n',
  ]);
  return (
    r !== null &&
    oneOf(LEDGERS, r.provider) &&
    oneOf(PAGE_FAMILIES, r.family) &&
    ledgerOf(r.family) === r.provider &&
    whole(r.mapping, 1, 10_000) &&
    oneOf(TASK_ANSWERS, r.suggested) &&
    oneOf(TASK_ANSWERS, r.confirmed) &&
    oneOf(CONFIDENCE_BANDS, r.band) &&
    oneOf(ANSWER_REASONS, r.reason) &&
    whole(r.n, LEAST_ANSWERS, MOST_ANSWERS)
  );
}

/** What a row is about. Two rows about the same thing would count one practice twice. */
export const rowKey = (r: CorrectionRow): string =>
  [r.family, r.mapping, r.suggested, r.confirmed, r.band, r.reason].join('|');

function isCorrectionBody(v: unknown): v is CorrectionBody {
  const b = fields(v, ['v', 'rows']);
  return (
    b?.v === 1 &&
    Array.isArray(b.rows) &&
    b.rows.length > 0 &&
    b.rows.length <= MOST_ROWS &&
    b.rows.every(isCorrectionRow) &&
    new Set(b.rows.map(rowKey)).size === b.rows.length
  );
}

/** What was asked, or null when it is not exactly one of the calls above. */
export function checkCall(value: unknown): Call | null {
  if (!isObject(value) || !isToken(value.token)) return null;
  switch (value.op) {
    case 'join':
      return fields(value, ['op', 'invite', 'token']) && isInvite(value.invite)
        ? (value as Call)
        : null;
    case 'leave':
      return fields(value, ['op', 'token'], ['invite']) &&
        (value.invite === undefined || isInvite(value.invite))
        ? (value as Call)
        : null;
    case 'drop':
      return fields(value, ['op', 'token', 'n', 'purpose'], ['period', 'change']) &&
        whole(value.n, 1, Number.MAX_SAFE_INTEGER) &&
        oneOf(PURPOSES, value.purpose) &&
        (value.period === undefined || isPeriod(value.purpose, value.period)) &&
        (value.change === undefined ||
          (value.purpose === 'outcome' &&
            value.period !== undefined &&
            oneOf(CHANGE_TYPES, value.change)))
        ? (value as Call)
        : null;
    case 'put': {
      if (
        !fields(value, ['op', 'token', 'n', 'consent', 'purpose', 'period', 'body']) ||
        !whole(value.n, 1, Number.MAX_SAFE_INTEGER) ||
        !whole(value.consent, 1, 1000) ||
        !oneOf(PURPOSES, value.purpose) ||
        !isPeriod(value.purpose, value.period)
      )
        return null;
      const good = {
        peer: isPeerBody,
        outcome: isOutcomeBody,
        correction: isCorrectionBody,
      }[value.purpose](value.body);
      return good ? (value as unknown as Call) : null;
    }
    default:
      return null;
  }
}

/** Every word a group can be named with. */
const PATH_WORDS: ReadonlySet<string> = new Set([
  ...SERVICE_MIXES,
  ...PRACTICE_SIZES,
  ...DOCUMENT_VOLUMES,
  ...CHANGE_TOOLS,
  ...CHANGE_TYPES,
  'several',
  'none',
]);

function isCell(v: unknown, kind: ReleaseKind): v is Cell {
  const c = fields(v, ['metric', 'path', 'practices', 'median'], ['middle', 'unusable']);
  if (!c || !oneOf(SAMPLE_BANDS, c.practices)) return false;
  let grid: { min: number; max: number; step: number };
  if (kind === 'peer') {
    if (!isSharedMetric(c.metric)) return false;
    grid = SHARED_METRICS[c.metric];
  } else {
    if (!oneOf(OUTCOME_METRICS, c.metric)) return false;
    grid = RELATIVE;
  }
  const value = (n: unknown) => onGrid(n, grid.min, grid.max, grid.step);
  if (
    !Array.isArray(c.path) ||
    c.path.length === 0 ||
    c.path.length > 4 ||
    !c.path.every((p) => typeof p === 'string' && PATH_WORDS.has(p)) ||
    !value(c.median)
  )
    return false;
  const small = c.practices === '20-49';
  if (c.middle !== undefined) {
    if (small || !Array.isArray(c.middle) || c.middle.length !== 2 || !c.middle.every(value))
      return false;
    const [low, high] = c.middle as [number, number];
    if (low > (c.median as number) || high < (c.median as number)) return false;
  }
  return (
    c.unusable === undefined || (kind === 'outcome' && !small && onGrid(c.unusable, 0, 100, 10))
  );
}

/** A release, or null when it is not one made under these rules. */
export function checkRelease(value: unknown): Release | null {
  const r = fields(value, ['v', 'kind', 'period', 'built', 'rules', 'cells']);
  if (r?.v !== 1 || (r.kind !== 'peer' && r.kind !== 'outcome')) return null;
  const { kind } = r;
  const rules = fields(r.rules, Object.keys(RELEASE_RULES));
  if (
    !isPeriod(kind, r.period) ||
    typeof r.built !== 'string' ||
    !DAY.test(r.built) ||
    !rules ||
    Object.entries(RELEASE_RULES).some(([k, v]) => rules[k] !== v) ||
    !Array.isArray(r.cells) ||
    r.cells.length > 2000 ||
    !r.cells.every((c) => isCell(c, kind))
  )
    return null;
  return r as unknown as Release;
}

// ---- When things happen. Days are in UTC, the same for everyone.

/** First and last day of the month after a period on which its figures are taken. */
const WINDOW = { first: 8, last: 15 } as const;

/** When a period's figures are taken, from `from` up to but not including `to`. */
export function windowFor(period: string): { from: number; to: number } {
  const year = Number(period.slice(0, 4));
  // The month after the period, counted from 0 as Date.UTC does.
  const after = period.includes('H') ? (period.endsWith('1') ? 6 : 12) : Number(period.slice(5));
  return {
    from: Date.UTC(year, after, WINDOW.first),
    to: Date.UTC(year, after, WINDOW.last + 1),
  };
}

/** The moment a period begins. */
export const periodStart = (period: string): number =>
  Date.UTC(
    Number(period.slice(0, 4)),
    period.includes('H') ? (period.endsWith('1') ? 0 : 6) : Number(period.slice(5)) - 1,
    1,
  );

/** The period of a purpose whose window is open now, or null between windows. */
export function openPeriod(purpose: Purpose, now: number): string | null {
  const d = new Date(now);
  const before = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  const [year, month] = [before.getUTCFullYear(), before.getUTCMonth() + 1];
  if (purpose === 'outcome' && month % 6 !== 0) return null;
  const period =
    purpose === 'outcome' ? `${year}-H${month / 6}` : `${year}-${String(month).padStart(2, '0')}`;
  const { from, to } = windowFor(period);
  return now >= from && now < to ? period : null;
}

/** Where a practice stands for a figure: its one path through the groups, broadest first. */
export function peerPath(metric: SharedMetric, t: Traits): string[] | null {
  if (SHARED_METRICS[metric].tree === 'practice') return [t.mix, t.size];
  // The same work with different applications: only alongside a like amount of paperwork.
  return t.volume && t.capture ? [t.mix, t.volume, t.capture] : null;
}

export const outcomePath = (b: OutcomeBody): string[] => [
  b.change,
  b.mix,
  ...(b.to ? [b.to, ...(b.from ? [b.from] : [])] : []),
];
