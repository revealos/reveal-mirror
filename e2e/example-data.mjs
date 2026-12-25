// A small practice with a known answer: two clients on fixed fees, staff time at £50 an hour.
// Last month, client A is worth £270 overall while its bookkeeping costs £150 more than its part of
// the fee. The unit tests, the browser test and `pnpm example` all load these same records.
import { REGISTRY_VERSION } from '../packages/core/src/bench/metrics.ts';
import { MAPPINGS } from '../packages/core/src/providers/mappings.ts';

const MIN = 60_000;
export const A = 'xero.example-a';
export const B = 'qbo.example-b';

/** Work without a break: one page open, with a checkpoint every minute. */
export function stretch(start, minutes, orgKey, workflow) {
  const provider = orgKey?.startsWith('qbo.') ? 'quickbooks' : 'xero';
  const observations = [
    { kind: 'lifecycle', ts: start, event: 'sw-start' },
    { kind: 'focus', ts: start, windowFocused: true },
    { kind: 'idle', ts: start, state: 'active' },
    { kind: 'activeTab', ts: start, tabId: 1 },
    {
      kind: 'context',
      ts: start,
      tabId: 1,
      provider,
      orgKey,
      workflow,
      source: orgKey ? 'url' : 'none',
    },
  ];
  for (let m = 1; m <= minutes; m++) observations.push({ kind: 'checkpoint', ts: start + m * MIN });
  observations.push({ kind: 'focus', ts: start + minutes * MIN, windowFocused: false });
  return observations;
}

const monthOf = (now, back) => {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth() - back, 1);
};
export const keyOf = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/** The first weekdays of a month, as midnights. */
function weekdays(first) {
  const days = [];
  for (const d = new Date(first); days.length < 12; d.setDate(d.getDate() + 1))
    if (d.getDay() % 6 !== 0) days.push(d.getTime());
  return days;
}
const HOUR = 60 * MIN;
const at = (day, hour) => day + hour * HOUR;

/**
 * This month so far: receipts opened between two pages of one client, in an application that does
 * not say whose they are. Mirror suggests a client for each, and learns from the answers.
 */
export function everyday(now) {
  const today = new Date(now).setHours(0, 0, 0, 0);
  const days = weekdays(monthOf(now, 0)).filter((d) => d < today);
  return days.flatMap((day, i) => {
    const client = i % 3 === 2 ? B : A;
    const [page, receipts, next] = [
      stretch(at(day, 9), 60, client, 'bank_reconciliation'),
      stretch(at(day, 10), 25, null, 'purchases').map((o) =>
        o.kind === 'context' ? { ...o, provider: 'dext' } : o,
      ),
      stretch(at(day, 10) + 25 * MIN, 45, client, 'bank_reconciliation'),
    ];
    // One sitting: the browser is not opened again between pages.
    const on = (list) => list.filter((o) => o.kind === 'context' || o.kind === 'checkpoint');
    return [...page.slice(0, -1), ...on(receipts), ...on(next), next.at(-1)];
  });
}

/** Everything the example puts in Mirror's store, for the time `now`. */
export function example(now) {
  const last = monthOf(now, 1);
  const before = monthOf(now, 2);
  const [d1, d2, d3, d4, d5] = weekdays(last);
  const [e1, e2, e3, e4] = weekdays(before);
  const observations = [
    // The month before: eight hours of A's books, half an hour of it chasing.
    ...stretch(at(e1, 9), 4 * 60, A, 'bank_reconciliation'),
    ...stretch(at(e2, 9), 4 * 60, A, 'bank_reconciliation'),
    ...stretch(at(e2, 14), 96, A, 'payroll'),
    ...stretch(at(e3, 9), 2 * 60, A, 'reporting'),
    ...stretch(at(e4, 9), 6 * 60, B, 'bank_reconciliation'),
    // Last month: eleven hours, three of them chasing.
    ...stretch(at(d1, 9), 6 * 60, A, 'bank_reconciliation'),
    ...stretch(at(d2, 9), 5 * 60, A, 'bank_reconciliation'),
    ...stretch(at(d3, 9), 96, A, 'payroll'),
    ...stretch(at(d4, 9), 2 * 60, A, 'reporting'),
    ...stretch(at(d5, 9), 6 * 60, B, 'bank_reconciliation'),
  ];
  const cell = (day) => ({ day, orgKey: A, workflow: 'bank_reconciliation' });
  const chased = (id, day, ms) => ({
    kind: 'split',
    id,
    ts: now - 5,
    cell: cell(day),
    activity: 'chasing_documents',
    ms,
  });
  const fee = (orgKey, parts) => ({
    kind: 'fee-split',
    id: `split-${orgKey}`,
    ts: now - 4,
    orgKey,
    parts,
    from: keyOf(before),
  });
  const facts = [
    chased('chased-1', d1, 2 * HOUR),
    chased('chased-2', d2, HOUR),
    chased('chased-0', e1, HOUR / 2),
    fee(A, [
      { service: 'bookkeeping', pence: 40_000 },
      { service: 'payroll', pence: 20_000 },
      { service: 'advisory', pence: 40_000 },
    ]),
    fee(B, [{ service: 'bookkeeping', pence: 60_000 }]),
    {
      kind: 'service',
      id: 'reports-are-advice',
      ts: now - 3,
      orgKey: A,
      workflow: 'reporting',
      activity: null,
      service: 'advisory',
      from: null,
      to: null,
      ms: null,
    },
  ];
  const months = [keyOf(before), keyOf(last)];
  return {
    observations,
    facts,
    clients: [
      { orgKey: A, ref: 1, firstSeen: 0, label: 'Client A' },
      { orgKey: B, ref: 2, firstSeen: 0, label: 'Client B' },
    ],
    fees: [
      { orgKey: A, feePence: 100_000, set: keyOf(before) },
      { orgKey: B, feePence: 60_000, set: keyOf(before) },
    ],
    meta: {
      labourPence: 5_000,
      labourSet: keyOf(before),
      soleClients: months.flatMap((m) => [`${A}|${m}`, `${B}|${m}`]),
    },
  };
}

/**
 * A practice of three with six clients, for the last six months. Four months ago it began asking
 * for papers on a set day, and time spent chasing fell from nine hours a month to six.
 */
export function wholePractice(now) {
  const random = (bytes) =>
    Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('base64url');
  const keys = Array.from({ length: 6 }, (_, i) => `xero.example-${i + 1}`);
  const names = ['Client A', 'Client B', 'Client C', 'Client D', 'Client E', 'Client F'];
  const months = [6, 5, 4, 3, 2, 1].map((back) => ({ back, month: keyOf(monthOf(now, back)) }));
  const total = ({ back, month }) => ({
    v: 1,
    month,
    clients: Object.fromEntries(
      keys.map((key) => [
        key,
        {
          chasing_documents: (back > 4 ? 1.5 : 1) * HOUR,
          bank_reconciliation: 3 * HOUR,
          purchases: 2 * HOUR,
          payroll: 1.5 * HOUR,
        },
      ]),
    ),
    counts: Object.fromEntries(keys.map((key, i) => [key, { revisits: 2 + (i % 3) }])),
    labels: Object.fromEntries(keys.map((key, i) => [key, names[i]])),
    contributors: 3,
    asks: true,
    agreed: 3,
  });
  return {
    practice: {
      id: random(16),
      key: random(32),
      salt: random(32),
      role: 'owner',
      joinedAt: monthOf(now, 8).getTime(),
      noticeSeen: true,
    },
    practiceOrgs: { [A]: keys[0], [B]: keys[1] },
    practiceView: Object.fromEntries(months.map((m) => [m.month, total(m)])),
    practiceAdded: Object.fromEntries(months.map((m) => [m.month, { clients: {}, counted: true }])),
    practiceSync: { at: now, ok: true, okAt: now },
    marked: Object.fromEntries(months.map((m) => [m.month, 'all'])),
    traits: { mix: 'both', size: '2-5' },
    reviewActions: [
      {
        id: 'set-day',
        client: '',
        decision: 'Ask for papers on a set day each month',
        owner: 'Practice owner',
        due: '',
        status: 'open',
        created: monthOf(now, 4).getTime(),
        measure: {
          v: 1,
          change: 'request_cadence',
          startedOn: `${months[2].month}-01`,
          clients: 'all',
          target: { metric: 'chasing_share' },
          months: 2,
          reviewOn: `${months[5].month}-02`,
          created: monthOf(now, 4).getTime(),
          baseline: {
            at: monthOf(now, 4).getTime(),
            registry: REGISTRY_VERSION,
            rules: MAPPINGS.current,
            months: [],
          },
        },
      },
    ],
  };
}
