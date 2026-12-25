import { SERVICES, type ServiceId } from '@mirror/core';

/**
 * Which of Mirror's services a practice's own service is. Only names that say it plainly are
 * taken; a VAT return or management accounts could be more than one, so the person is asked.
 */
const PLAIN: [ServiceId, RegExp][] = [
  ['payroll', /\b(payroll|payslips?|paye|auto ?enrol\w*|p11d|cis returns?)\b/],
  ['bookkeeping', /\bbook ?keeping\b/],
  [
    'accounts',
    /\b(annual|year ?end|statutory|limited company|company|partnership|llp|sole trader|dormant|final) (limited company )?accounts\b|^accounts$|\baccounts production\b/,
  ],
  [
    'tax',
    /\b(self assessment|personal tax|corporation tax|partnership tax|ct600|sa100|sa800|tax returns?|capital gains)\b/,
  ],
  ['advisory', /\b(advisory|advice|consultancy|consulting|virtual (fd|cfo)|forecast\w*)\b/],
];

export const serviceKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** The one service a name plainly is. Null when it is none, or names two of them. */
export function guessService(name: string): ServiceId | null {
  const text = serviceKey(name);
  if (/\bvat\b/.test(text)) return null;
  const found = PLAIN.filter(([, r]) => r.test(text)).map(([id]) => id);
  // "Accounts and tax return" is two services sold as one.
  if (/\baccounts\b/.test(text) && found[0] !== 'accounts') return null;
  return found.length === 1 ? (found[0] as ServiceId) : null;
}

/** What the person said, by service name. Null: it is none of them. */
export type ServiceChoices = Record<string, ServiceId | null>;

export function serviceOf(name: string | null, said: ServiceChoices): ServiceId | null {
  if (name === null) return null;
  const key = serviceKey(name);
  // Only what the person said: a service can have any name, such as that of a built-in property.
  return Object.hasOwn(said, key) ? (said[key] as ServiceId | null) : guessService(name);
}

export const isOwnService = (id: ServiceId) => !(SERVICES as readonly string[]).includes(id);
