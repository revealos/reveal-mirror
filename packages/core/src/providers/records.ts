import type { ProviderId } from '../types.ts';
import type { PageLocation } from './xero.ts';

/**
 * The only kinds of record whose identifier Mirror reads from a page address. Each is published
 * here and in docs/PRIVACY-MODEL.md; a kind is added only once its address has been seen in a
 * demo account. The identifier is replaced by a keyed hash on this device straight away, so it
 * can tell when the same record is opened again without keeping which record it was.
 *
 * Never added: anything that identifies a person (staff, users, employees).
 */
export interface RecordType {
  provider: ProviderId;
  type: string;
  /** What it is, in the words the privacy page uses. */
  description: string;
  hosts: readonly string[];
  /** Matches the whole path; the first group is the identifier. */
  path: RegExp;
}

export const RECORD_TYPES: readonly RecordType[] = [
  {
    provider: 'xero',
    type: 'invoice',
    description: 'A sales invoice opened in Xero',
    hosts: ['go.xero.com'],
    path: /^\/app\/(?:!|%21)[^/]+\/invoicing\/view\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i,
  },
  {
    provider: 'sage',
    type: 'bank_account',
    description: 'A bank account opened in Sage',
    hosts: ['accounts-extra.sageone.com', 'accounts.sageone.com'],
    path: /^\/banking\/bank_accounts\/(\d{1,12})\/?$/,
  },
  {
    provider: 'freeagent',
    type: 'tax_return',
    description: 'An income tax return opened in FreeAgent',
    hosts: ['freeagent.com'],
    path: /^\/tax\/income_tax\/(\d{1,12})\/?$/,
  },
];

export interface PageRecord {
  type: string;
  /** Raw identifier from the address. Hash it before keeping it anywhere. */
  code: string;
}

function hostMatches(host: string, allowed: readonly string[]): boolean {
  return allowed.some((a) => host === a || host.endsWith(`.${a}`));
}

/** The record a page address shows, if it is one of the published kinds. */
export function recordFromPage(provider: ProviderId, loc: PageLocation): PageRecord | null {
  const host = loc.host.toLowerCase();
  for (const r of RECORD_TYPES) {
    if (r.provider !== provider || !hostMatches(host, r.hosts)) continue;
    const m = r.path.exec(loc.pathname);
    if (m?.[1]) return { type: r.type, code: m[1].toLowerCase() };
  }
  return null;
}
