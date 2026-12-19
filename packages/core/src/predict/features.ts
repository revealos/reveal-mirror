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
 * read once to compute `orgLike` and `words`, then dropped: a candidate never carries a name.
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

const ORG_LIKE =
  /(\b(ltd|limited|llp|plc|inc|llc|lp|cic|company|group|holdings|partners|partnership|trust)\.?$)|\((uk|gb|ireland|nz|au)\)$|&\s*co\.?$/i;

/** Whether a piece of text reads like an organisation's name. */
export function looksLikeOrg(text: string): boolean {
  return ORG_LIKE.test(text.trim());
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
