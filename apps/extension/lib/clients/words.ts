import type { AgreedValue, Term } from '@mirror/core';
import type { SentaFault } from '../net/senta.ts';
import type { Charged, MappingFault, PlainRole } from './columns.ts';
import type { Fault } from './connectors.ts';
import type { Doubt, FoundClient, Issue, SourceId } from './found.ts';
import type { SheetFault } from './sheet.ts';

export const exact = (pence: number) =>
  `£${(pence / 100).toLocaleString('en-GB', {
    minimumFractionDigits: pence % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;

/** What was read, as the person knows it. */
export const readFrom = (source: SourceId): 'account' | 'list' | 'file' =>
  source === 'sodium' ? 'account' : source === 'senta' ? 'list' : 'file';

export const ROLE_WORDS: Record<PlainRole, string> = {
  'client-name': 'Client name',
  'first-name': 'First name',
  'last-name': 'Last name',
  'client-id': 'Client’s ID or code',
  company: 'Company number',
  trading: 'Trading name',
  'client-type': 'Type of client',
  'client-status': 'Client’s status',
  service: 'Service, one on each line',
  'service-list': 'Services, all in one cell',
  'service-status': 'Service’s status',
  package: 'Package',
  basis: 'What the price is for',
  quantity: 'Quantity',
  discount: 'Discount',
  vat: 'VAT',
  from: 'Start date',
  to: 'End date',
  invoiced: 'Amount invoiced',
  collected: 'Amount paid',
};

export const CHARGED_WORDS: Record<Charged, string> = {
  monthly: 'a month',
  annual: 'a year',
  quarterly: 'a quarter',
  weekly: 'a week',
  'one-off': 'once',
  hour: 'an hour',
  day: 'a day',
  unit: 'for each unit',
};

export const SHEET_FAULTS: Record<SheetFault, string> = {
  empty: 'There are no rows below the headings in this file.',
  'too-large': 'This file is too large to be a client list.',
  'not-a-sheet': 'This is not a spreadsheet Mirror can read. Choose a CSV or Excel (.xlsx) file.',
  locked:
    'This file has a password or is in the older Excel format. Save it as .xlsx or CSV and choose it again.',
};

export const LIVE_FAULTS: Record<Fault, string> = {
  key: 'Sodium did not accept this key. Check that all of it was copied, or make a new one.',
  permission:
    'This key may not see clients and their services. In Sodium, give it a role that can view both.',
  busy: 'Sodium has asked for fewer requests. Wait a few minutes and try again.',
  offline: 'Sodium could not be reached. Check your connection and try again.',
  changed: 'Sodium answered in a way Mirror does not know, so nothing was read.',
  stopped: 'Stopped. Nothing was changed.',
};

export const SENTA_FAULTS: Record<SentaFault, string> = {
  key: 'Senta did not accept this. Check that the address is your practice’s own, and that all of the key was copied.',
  busy: 'Senta has asked for fewer requests. Wait a few minutes and try again.',
  offline: 'Senta could not be reached. Check your connection and try again.',
  changed:
    'Senta did not give that list in a way Mirror can read. Check that the integration may see the list, or export it and choose the file instead.',
  stopped: 'Stopped. Nothing was changed.',
};

/** A key that worked before may be refused only because the address is no longer the practice's. */
export const SENTA_REFUSED_AGAIN =
  'Senta did not accept this key at this address. Use another key or, if your practice’s Senta address has changed, go back and choose Senta to connect the list at its new one.';

export function mappingFault(f: MappingFault, header: readonly string[]): string {
  if (f.why === 'no-client') return 'Say which column has the client’s name, ID or company number.';
  if (f.why === 'twice') return `Two columns are set as “${ROLE_WORDS[f.is]}”. Keep one.`;
  const named = (column: number) => `“${header[column] || `Column ${column + 1}`}”`;
  if (f.why === 'alike') {
    const which = f.columns.map(named).join(' and ');
    return f.is === 'fee'
      ? `${which} are set as the same fee. Set the ones that are not charged now to “Not used”, or say which service each is for.`
      : `${which} both say how often the same fee is charged. Say which service each is for.`;
  }
  return `Say how often ${named(f.column)} is charged.`;
}

export const ISSUE_WORDS: Record<Issue['kind'], (n: number) => string> = {
  'no-name': (n) =>
    `${count(n, 'line has', 'lines have')} no client, and ${n === 1 ? 'was' : 'were'} left out`,
  'total-row': (n) =>
    `${count(n, 'line is a total', 'lines are totals')}, and ${n === 1 ? 'was' : 'were'} left out`,
  'same-row': (n) => `${count(n, 'line is', 'lines are')} there twice, and counted once`,
  'same-client': (n) =>
    `${count(n, 'line has', 'lines have')} the same name as another client, and ${n === 1 ? 'was' : 'were'} kept apart`,
  'not-joined': (n) =>
    `${count(n, 'line', 'lines')} could be for more than one client with that name, and ${n === 1 ? 'was' : 'were'} not used`,
  'zero-fee': (n) => `${count(n, 'fee is', 'fees are')} £0, and taken as not known`,
  'other-money': (n) =>
    `${count(n, 'amount', 'amounts')} invoiced or paid ${n === 1 ? 'is' : 'are'} not in pounds, and not shown`,
  'bad-company': (n) =>
    `${count(n, 'company number is', 'company numbers are')} not in the usual form, and not used`,
  'bad-day': (n) =>
    `${count(n, 'date', 'dates')} could not be read, and ${n === 1 ? 'was' : 'were'} not used`,
  'list-moved': () =>
    'The list changed while it was read, so a client may be missing. Read it again to be sure',
  'not-read': (n) => `${count(n, 'client’s services', 'clients’ services')} could not be read`,
  'no-number': (n) =>
    `${count(n, 'client’s company number', 'clients’ company numbers')} could not be read. ${n === 1 ? 'If it is new to Mirror, it was' : 'Any that are new to Mirror were'} matched by name`,
};

export function doubtWords(d: Doubt): string {
  switch (d.why) {
    case 'service-twice':
      return `${d.service} is there twice at different prices.`;
    case 'service-repeated':
      return `${d.service} is there twice at one price, and counted once.`;
    case 'service-both':
      return `${d.service} is there twice at one price, and both are counted.`;
    case 'package-price':
      return `Each service${d.name ? ` in ${d.name}` : ''} has the same price, which may be the price of ${d.name ? 'all of it' : 'them all'}.`;
    case 'status-text':
      return `“${d.text}” is not a status Mirror knows, so this may not be charged now.`;
    case 'total-differs':
      return `The client’s own fee, ${exact(d.pence)} a month, is not what its services come to.`;
    case 'two-periods':
      return `“${d.text}” is not the period another column gives.`;
    case 'quantity':
      return `There are ${d.quantity}${d.service ? ` of ${d.service}` : ''}, and nothing says the price is for each.`;
    case 'basis-text':
      return `“${d.text}” is not something Mirror knows a price can be for.`;
    case 'discount-text':
      return `The discount “${d.text}” could not be taken off.`;
    case 'discount-off':
      return `The discount “${d.text}” may already be off this fee.`;
    case 'other-column':
      return `“${d.text}” has an amount, and is not used.`;
    case 'two-fees':
      return `Two fees${d.service ? ` for ${d.service}` : ''} do not agree.`;
    case 'price-text':
      return `“${d.text}” is not an amount.`;
    case 'other-money':
      return `“${d.text}” is not in pounds, so it is not used. Add the fee in pounds on the dashboard.`;
    case 'frequency-text':
      return `“${d.text}” is not a period Mirror knows.`;
    case 'not-read':
      return 'Its services could not be read.';
  }
}

const list = (names: readonly string[]) =>
  names.length > 3
    ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
    : names.join(', ');

/** What was found besides the fee, and why it is not in it. Each is one short sentence. */
export function feeNotes(found: FoundClient, value: AgreedValue): string[] {
  const out = found.doubts.map(doubtWords);
  const of = (gap: string) =>
    value.unknown.filter((u) => u.gap === gap).map((u) => u.name ?? 'the fee');
  const [price, often, quantity, vat] = ['price', 'frequency', 'quantity', 'vat'].map(of) as [
    string[],
    string[],
    string[],
    string[],
  ];
  const unread = found.doubts.some((d) =>
    ['price-text', 'other-money', 'other-column', 'two-fees', 'total-differs', 'not-read'].includes(
      d.why,
    ),
  );
  if (price.length && !unread) out.push(`No price for ${list(price)}.`);
  if (often.length && !found.doubts.some((d) => d.why === 'frequency-text'))
    out.push(`Nothing says how often ${list(often)} is charged.`);
  if (quantity.length) out.push(`${list(quantity)}: charged by quantity, so not counted.`);
  if (vat.length) out.push(`Nothing says how much VAT is in ${list(vat)}.`);
  if (value.expected)
    out.push(`About ${exact(value.expected.monthlyPence)} a month more, at usual quantities.`);
  if (value.oneOffPence > 0) out.push(`${exact(value.oneOffPence)} charged once, not counted.`);
  const forAll = found.terms.some((t: Term) => t.name === null || t.pack?.whole);
  if (found.services.length && !forAll) out.push(`No price for ${list(found.services)}.`);
  for (const r of found.revenue)
    out.push(
      `${exact(r.pence)} ${r.kind === 'invoiced' ? 'invoiced' : 'paid'}, which is not used as a fee.`,
    );
  return out;
}
