import type { WorkflowId } from '../types.ts';

/**
 * The fixed task list a predictor chooses from. It is Mirror's own list of areas of work, plus
 * `unknown` for an answer the predictor is not sure enough to give. Benchmark labels use exactly
 * these codes.
 */
export const TASKS: readonly WorkflowId[] = [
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
];
export type TaskLabel = WorkflowId | 'unknown';

/** The part of the page an element sits in, from the nearest landmark around it. */
export type Region = 'banner' | 'navigation' | 'main' | 'complementary' | 'dialog' | 'other';

/**
 * An element that might show which client is open, described only by its shape. Its text is
 * read once to compute `orgLike`, `action` and `words`, then dropped: a candidate never carries a name.
 */
export interface Candidate {
  /** Short-lived reference, valid for one reading of one page. */
  id: string;
  role: 'button' | 'link' | 'heading' | 'combobox' | 'text';
  region: Region;
  /** Opens a menu or list, as an organisation switcher does. */
  popup: boolean;
  depth: number;
  /** Position among the candidates, in page order. */
  order: number;
  words: number;
  /** The text ends like an organisation's name (Ltd, Limited, LLP, plc, "(UK)" and so on). */
  orgLike: boolean;
  /** The text reads as a command ("Add bill", "New transaction"), which no client name does. */
  action: boolean;
}

/**
 * Everything a predictor may see of a page. Text appears only as short interface labels that
 * pass `uiLabel` (no digits, amounts, emails or organisation-like names) and the address only
 * as a template with every identifier replaced.
 */
export interface PageFeatures {
  app: string;
  /** The application's own host name, such as go.xero.com. */
  host: string;
  /** Page address path with identifiers replaced, for example `/app/{org}/bank-rec/{id}`. */
  route: string;
  /** Interface labels by kind, for example `h:reconcile` or `button:find & match`. */
  landmarks: string[];
  candidates: Candidate[];
}

/** Legal-form markers that name an organisation wherever they appear in a piece of text. */
const ORG_MARKER =
  /\b(ltd|limited|llp|plc|inc|llc|lp|cic|gmbh|pty)\b\.?|\((uk|gb|ireland|nz|au|us)\)|&\s*co\b/i;
/**
 * Words that name an organisation only when they end the text and follow a name ("Smith Group",
 * but not "Company", "My Company", "Company details" or "Add to group").
 */
const ORG_SUFFIX = /\S\s+(company|group|holdings|partners|partnership|trust)\.?$/i;
const NOT_A_NAME = /^(my|your|our|this|all|any)\b/i;

/** Verbs that start a command's label, such as "Add bill" or "New transaction". */
const ACTION = new RegExp(
  `^(${[
    'add',
    'new',
    'create',
    'edit',
    'delete',
    'remove',
    'save',
    'cancel',
    'run',
    'print',
    'pay',
    'send',
    'manage',
    'view',
    'show',
    'hide',
    'give',
    'clean',
    'export',
    'import',
    'upload',
    'download',
    'filter',
    'filters',
    'sort',
    'search',
    'customise',
    'customize',
    'record',
    'reconcile',
    'match',
    'approve',
    'submit',
    'find',
    'go',
    'open',
    'close',
    'switch',
    'change',
    'learn',
    'help',
    'more',
    'settings',
    'feedback',
  ].join('|')})\\b`,
  'i',
);

/** Whether a piece of text reads like, or contains, an organisation's name. */
export function looksLikeOrg(text: string): boolean {
  const t = text.trim();
  if (ORG_MARKER.test(t)) return true;
  return ORG_SUFFIX.test(t) && !NOT_A_NAME.test(t) && !ACTION.test(t);
}

/** Whether a label reads as a command rather than a name: it starts with a verb such as "Add". */
export function looksLikeAction(text: string): boolean {
  return ACTION.test(text.trim());
}

const MAX_LABEL_CHARS = 40;
const MAX_LABEL_WORDS = 6;

/**
 * Normalises an interface label, or returns null when it could carry client data: anything with
 * digits, currency, an email or web address, anything long, and anything that reads like an
 * organisation's name. What remains is the application's own wording, such as "Reconcile".
 */
export function uiLabel(text: string | null | undefined): string | null {
  if (!text) return null;
  const clean = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!clean || clean.length > MAX_LABEL_CHARS) return null;
  if (clean.split(' ').length > MAX_LABEL_WORDS) return null;
  if (/[\d£$€@#]|https?:|www\./.test(clean)) return null;
  if (looksLikeOrg(clean)) return null;
  return clean;
}

/** Replaces identifiers in a page path so that only its shape is kept. Queries are dropped. */
export function routeTemplate(pathname: string): string {
  const segments = pathname
    .split(/[?#]/)[0]
    ?.split('/')
    .filter(Boolean)
    .map((raw) => {
      const s = raw.toLowerCase();
      if (/^!.+!$/.test(s)) return '{org}';
      if (/\d/.test(s) && s.length >= 4) return '{id}';
      if (/^[0-9a-f-]{8,}$/.test(s)) return '{id}';
      if (s.length > 40) return '{id}';
      return s;
    });
  return `/${(segments ?? []).join('/')}`;
}
