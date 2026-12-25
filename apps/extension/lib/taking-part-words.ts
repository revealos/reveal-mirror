/** What is sent for comparisons, and what comes back, in the words shown on screen. */
import type {
  ChangeType,
  Contribution,
  CorrectionRow,
  FamilyId,
  OutcomeMetric,
  SharedMetric,
  TaskAnswer,
  Traits,
  Unusable,
} from '@mirror/core';
import { PROVIDER_LABELS, WORKFLOW_LABELS } from './summary.ts';

export const MIX_LABELS: Record<Traits['mix'], string> = {
  bookkeeping: 'Bookkeeping',
  accounts_tax: 'Accounts and tax',
  both: 'Both of those',
};
export const SIZE_LABELS: Record<Traits['size'], string> = {
  '1': 'Just me',
  '2-5': '2 to 5',
  '6-15': '6 to 15',
  '16+': '16 or more',
};
export const VOLUME_LABELS: Record<NonNullable<Traits['volume']>, string> = {
  under_500: 'Under 500',
  '500-2000': '500 to 2,000',
  over_2000: 'Over 2,000',
};
export const CHANGE_LABELS: Record<ChangeType, string> = {
  process: 'A change to how the work is done',
  onboarding: 'Taking on a client',
  request_cadence: 'How often clients are asked for things',
  fee: 'A fee change',
  staffing: 'A change of staff',
  software_added: 'New software',
  software_replaced: 'A change of software',
  software_removed: 'Stopping using software',
};
const METRIC_LABELS: Record<SharedMetric | OutcomeMetric, string> = {
  'chasing_share@1': 'Time finding invoices and chasing documents',
  'reconciliation_share@1': 'Time on reconciliation',
  'repeat_visits_per_client@1': 'Return visits for each client',
  'minutes_per_client@1': 'Minutes for each client',
  'document_minutes_per_client@1': 'Minutes on paperwork for each client',
  'job_minutes@1': 'Time on the whole job',
};
const WHY_LABELS: Record<Unusable, string> = {
  coverage: 'too much of the time had no known task',
  clients_changed: 'the clients were not the same before and after',
  workload: 'the amount of work changed',
  overlap: 'something else changed at the same time',
  zero_baseline: 'there was none before',
  no_follow_up: 'it was not looked at again',
};
const FAMILY_LABELS: Record<FamilyId, string> = {
  xero_home: 'home page',
  xero_files: 'files pages',
  xero_projects: 'projects pages',
  xero_products: 'products and services page',
  quickbooks_home: 'home page',
  quickbooks_items: 'products and services page',
  quickbooks_projects: 'projects pages',
  quickbooks_attachments: 'attachments page',
  sage_home: 'home page',
  sage_products: 'products and services page',
  freeagent_files: 'files page',
  freeagent_projects: 'projects pages',
  freeagent_timeslips: 'timeslips pages',
  freeagent_dividends: 'dividends page',
};

const app = (id: string) =>
  id === 'none' ? 'none' : id === 'several' ? 'more than one' : (PROVIDER_LABELS[id] ?? id);
/** "Xero files pages". */
export const familyName = (family: FamilyId): string =>
  `${app(family.split('_')[0] ?? '')} ${FAMILY_LABELS[family]}`;
const task = (t: TaskAnswer) => (WORKFLOW_LABELS[t] ?? t).toLowerCase();

function figure(metric: SharedMetric, value: number): string {
  const amount = metric.endsWith('_share@1') ? `${value}%` : `${value}`;
  return `${METRIC_LABELS[metric]}: ${amount}`;
}

const answered = (r: CorrectionRow): string => {
  const said = r.suggested === 'other' ? 'no task' : task(r.suggested);
  const right =
    r.reason === 'confirmed'
      ? 'you said that was right'
      : r.reason === 'unsupported'
        ? 'you said none of the tasks fits'
        : r.reason === 'no_answer'
          ? 'you said you were not sure'
          : `you said ${task(r.confirmed)}`;
  return `${familyName(r.family)}: Mirror suggested ${said}, ${right}, ${r.n === 20 ? '20 times or more' : `${r.n} times`}`;
};

/** Everything a contribution says, one line each. */
export function described(c: Contribution): string[] {
  switch (c.purpose) {
    case 'peer': {
      const { mix, size, volume, capture } = c.body.traits;
      return [
        `Month: ${c.period}`,
        `Practice: ${MIX_LABELS[mix].toLowerCase()}, people ${SIZE_LABELS[size].toLowerCase()}${
          volume ? `, bills a month ${VOLUME_LABELS[volume].toLowerCase()}` : ''
        }${capture ? `, reads bills with ${app(capture)}` : ''}`,
        ...Object.entries(c.body.values).map(([m, v]) => figure(m as SharedMetric, v)),
      ];
    }
    case 'outcome': {
      const { change, metric, mix, from, to, relative, why } = c.body;
      return [
        `Half-year: ${c.period}`,
        `Change: ${CHANGE_LABELS[change].toLowerCase()}`,
        ...(from ? [`From: ${app(from)}`] : []),
        ...(to ? [`To: ${app(to)}`] : []),
        `Practice: ${MIX_LABELS[mix].toLowerCase()}`,
        relative === null
          ? `${METRIC_LABELS[metric]}: no result, because ${why ? WHY_LABELS[why] : 'it is not known'}`
          : `${METRIC_LABELS[metric]}: ${relative === 0 ? 'no change' : `${Math.abs(relative)}% ${relative < 0 ? 'less' : 'more'}`}`,
      ];
    }
    case 'correction':
      return [`Month: ${c.period}`, ...c.body.rows.map(answered)];
  }
}
