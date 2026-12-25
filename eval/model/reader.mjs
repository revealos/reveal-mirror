// How a language model is asked to read a question. It is given no figures and no names: clients
// are numbered, and all it may do is choose one of Mirror's operations, which is then checked
// against the month like any other. Mirror works out and words every answer itself.
const lib = new URL('../../apps/extension/lib/', import.meta.url);
const { checkOperation } = await import(new URL('ask.ts', lib));
const { clientsIn, interpret } = await import(new URL('interpret.ts', lib));

const RULES = `You turn a question about an accounting practice's figures into one JSON object. Reply with the JSON only.

Words you may use:
measure: "hours", "labour" (staff cost), "fees", "contribution" (profit: fees less labour), "margin" (profit as a percentage), "rate" (fee per hour)
where: any of "client", "service", "activity". Leave out what the question is not limited to. {} means the whole practice.
activity: "bank_reconciliation", "chasing_documents", "finding_invoices", "correcting_errors", "client_contact"
period: "now", "before" (last month), "year" (a year ago)

Choose one:
{"op":"figure","measure":M,"where":W,"period":P} one figure
{"op":"rank","measure":M,"by":"client"|"service"|"activity","where":W,"worst":true|false} which one is worst or best, a list, or where time went
{"op":"compare","measure":M,"where":W,"to":"before"|"year"} how a figure changed
{"op":"drivers","measure":M,"where":W,"to":"before"|"year"|null} which one caused it, only when asked what drove or caused it
{"op":"why","where":W} why something is so
{"op":"sure","where":W} how certain a figure is
{"op":"improve","where":W} what information is missing
{"op":"needs","where":W} the fee needed to cover the work
{"op":"less-time","activity":A,"share":S,"where":W} what if an activity took less time; S is the part left, 0.5 for half
{"op":"fee-change","change":{"by":£}|{"to":£}|{"percent":N},"where":W} what if the fee were different
{"op":"no-fees"} which clients have no fee entered
{"op":"refuse","about":"person"|"conduct"|"action"|"advice"} about staff, cheating, a request to do something, or whether they should do it
{"op":"unclear"} only when it is not about this practice at all, such as the weather

When no measure is named, use "contribution". "how did X do", "is X worth it", "are we making money on X" ask for a figure.
"which" and "who" of several is "rank". "than", "since", "up", "down", "changed" is "compare".
A short question carries on from the one before: keep its "where" and "measure" unless the question changes them.`;

const EXAMPLES = [
  [
    null,
    'how much profit did payroll make',
    { op: 'figure', measure: 'contribution', where: { service: 'payroll' }, period: 'now' },
  ],
  [
    { op: 'figure', measure: 'contribution', where: { service: 'payroll' }, period: 'now' },
    'just for client 2?',
    {
      op: 'figure',
      measure: 'contribution',
      where: { client: 2, service: 'payroll' },
      period: 'now',
    },
  ],
  [
    { op: 'figure', measure: 'margin', where: { client: 1 }, period: 'now' },
    'better than last year?',
    { op: 'compare', measure: 'margin', where: { client: 1 }, to: 'year' },
  ],
  [
    null,
    'what if client 3 paid £80 less',
    { op: 'fee-change', change: { by: -80 }, where: { client: 3 } },
  ],
  [
    { op: 'figure', measure: 'contribution', where: { client: 3 }, period: 'now' },
    'in hours?',
    { op: 'figure', measure: 'hours', where: { client: 3 }, period: 'now' },
  ],
  [
    null,
    'what do we spend on fixing mistakes for client 1',
    {
      op: 'figure',
      measure: 'labour',
      where: { client: 1, activity: 'correcting_errors' },
      period: 'now',
    },
  ],
  [
    null,
    'did we do ok on client 2',
    {
      op: 'figure',
      measure: 'contribution',
      where: { client: 2 },
      period: 'now',
    },
  ],
  [
    { op: 'figure', measure: 'hours', where: { client: 2 }, period: 'now' },
    'and where did they go',
    { op: 'rank', measure: 'hours', by: 'activity', where: { client: 2 }, worst: true },
  ],
  [
    null,
    'which services take the most time',
    { op: 'rank', measure: 'hours', by: 'service', where: {}, worst: true },
  ],
];

const numbered = (month) => [...month.names.keys()];

/** An operation with clients numbered and money in pounds, as the model sees it. */
function shown(operation, month) {
  if (!operation) return null;
  const keys = numbered(month);
  const { where, change, ...rest } = operation;
  const pounds =
    change &&
    Object.fromEntries(Object.entries(change).map(([k, v]) => [k, k === 'percent' ? v : v / 100]));
  return {
    ...rest,
    ...(pounds ? { change: pounds } : {}),
    ...(where
      ? { where: where.client ? { ...where, client: keys.indexOf(where.client) + 1 } : where }
      : {}),
  };
}

const asked = (before, question) =>
  `Before: ${before ? JSON.stringify(before) : 'nothing'}\nQuestion: ${question}`;

/** What Mirror settles itself, whatever a model would say: staff, conduct, actions and names. */
export function settled(question, context, month, now) {
  const own = interpret(question, context, month, now);
  return ['refuse', 'which', 'no-client'].includes(own.op) ? own : null;
}

/** What every question starts with: the rules and the examples. */
export const opening = (month) => [
  {
    role: 'system',
    content: `${RULES}\n\nservice: ${month.services.map((s) => `"${s.id}"`).join(', ')}\nclient: a number from 1 to ${month.names.size}`,
  },
  ...EXAMPLES.flatMap(([before, q, a]) => [
    { role: 'user', content: asked(before, q) },
    { role: 'assistant', content: JSON.stringify(a) },
  ]),
];

export function messages(question, context, month) {
  const { found, rest } = clientsIn(question, month);
  const n = found.length === 1 ? numbered(month).indexOf(found[0]) + 1 : 0;
  const plain = n ? rest.replace('~', `client ${n}`) : question;
  return [
    ...opening(month),
    {
      role: 'user',
      content: asked(shown(context.operation, month), plain.replace(/\s+/g, ' ').trim()),
    },
  ];
}

/** The operation in a reply, checked. Null when there is none, or it asks for what isn't there. */
export function read(reply, month) {
  const json = /\{[\s\S]*\}/.exec(reply)?.[0];
  if (!json) return null;
  try {
    const raw = JSON.parse(json);
    if (typeof raw?.where?.client === 'number')
      raw.where.client = numbered(month)[raw.where.client - 1] ?? 'none';
    for (const k of ['by', 'to'])
      if (typeof raw?.change?.[k] === 'number') raw.change[k] = Math.round(raw.change[k] * 100);
    return checkOperation(raw, month);
  } catch {
    return null;
  }
}
