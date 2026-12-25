import type { ServiceId } from '@mirror/core';
import { useMemo, useState } from 'react';
import {
  answeredBefore,
  BASIS_WORDS,
  type Choice,
  type FeeChange,
  feeChange,
  feeFound,
  firstChoices,
  type ImportPlan,
  joinedSince,
  nameKnown,
  type Row,
  refusedBefore,
  shared,
  stillGone,
  withClient,
} from '../../lib/clients/directory.ts';
import { type ServiceChoices, serviceKey, serviceOf } from '../../lib/clients/services.ts';
import { count, exact, feeNotes, ISSUE_WORDS, readFrom } from '../../lib/clients/words.ts';
import type { ServiceName } from '../../lib/profit.ts';
import { sourceName } from './Start.tsx';

type Group = 'check' | 'new' | 'known' | 'same' | 'left';
const GROUPS: { id: Group; title: string; hint: string }[] = [
  {
    id: 'check',
    title: 'For you to check',
    hint: 'Mirror is not sure who these are or what they pay. Any you leave are not changed.',
  },
  { id: 'new', title: 'New to Mirror', hint: 'Each is added with its name, and its fee if known.' },
  { id: 'known', title: 'Already in Mirror', hint: 'These are matched, and something is new.' },
  { id: 'same', title: 'Nothing new', hint: 'These are as they were.' },
  {
    id: 'left',
    title: 'Left out',
    hint: 'Archived clients, prospects, and any you left out before.',
  },
];
const A_PAGE = 40;

function groupOf(
  plan: ImportPlan,
  row: Row,
  choice: Choice,
  change: FeeChange,
  said: ServiceChoices,
): Group {
  if (choice.client?.to === 'leave') return 'left';
  const refused = refusedBefore(plan, row, choice, said);
  if (choice.client === null || change.kind === 'end' || (change.kind === 'conflict' && !refused))
    return 'check';
  // Anything it asks was answered when this same fee was last looked at.
  if (answeredBefore(plan, row, choice, said)) return 'same';
  if (
    row.found.doubts.length > 0 ||
    (change.kind !== 'unknown' && feeFound(row, plan.month, said, false).part)
  )
    return 'check';
  if (choice.client.to === 'new') return 'new';
  return row.entry && (refused || change.kind === 'same' || change.kind === 'unknown')
    ? 'same'
    : 'known';
}

const clientCode = (c: Choice['client']) => (c === null ? '' : c.to === 'known' ? c.orgKey : c.to);

/** Who the client is in Mirror. The whole list is only drawn for a row that asks for it. */
function WhoSelect({
  plan,
  row,
  choice,
  onChange,
}: {
  plan: ImportPlan;
  row: Row;
  choice: Choice;
  onChange: (client: Choice['client']) => void;
}) {
  const [every, setEvery] = useState(false);
  const { match } = row;
  const offered = new Set<string>([
    ...(match.kind === 'matched' ? [match.key] : match.kind === 'unsure' ? match.keys : []),
    ...(choice.client?.to === 'known' ? [choice.client.orgKey] : []),
  ]);
  const known = every
    ? [...plan.known.values()].sort((a, b) => nameKnown(a).localeCompare(nameKnown(b)))
    : [...offered].flatMap((k) => plan.known.get(k) ?? []);
  return (
    <select
      aria-label={`Who ${row.found.name} is in Mirror`}
      value={clientCode(choice.client)}
      onChange={(e) => {
        const v = e.target.value;
        if (v === 'every') setEvery(true);
        else
          onChange(
            v === '' ? null : v === 'new' || v === 'leave' ? { to: v } : { to: 'known', orgKey: v },
          );
      }}
    >
      {match.kind === 'unsure' && <option value="">Choose</option>}
      {known.map((c) => (
        <option key={c.orgKey} value={c.orgKey}>
          {nameKnown(c)}
        </option>
      ))}
      <option value="new">A new client</option>
      <option value="leave">Leave out</option>
      {!every && plan.known.size > known.length && <option value="every">Another client…</option>}
    </select>
  );
}

function why(row: Row): string | null {
  const { match, found } = row;
  if (match.kind === 'matched') return BASIS_WORDS[match.basis];
  if (match.kind === 'unsure')
    return match.why === 'similar'
      ? 'The name is similar to one in Mirror'
      : match.why === 'same-name'
        ? 'More than one client has this name'
        : 'This could be a client that is already matched';
  if (found.state === 'archived') return 'Archived';
  if (found.state === 'prospect') return 'A prospect';
  return null;
}

function OneRow({
  plan,
  row,
  choice,
  said,
  beside,
  onClient,
  onChange,
}: {
  plan: ImportPlan;
  row: Row;
  choice: Choice;
  said: ServiceChoices;
  /** Other rows given to the same client. */
  beside: readonly Row[];
  onClient: (client: Choice['client']) => void;
  onChange: (c: Choice) => void;
}) {
  const { found } = row;
  const agreed = feeFound(row, plan.month, said, false);
  const typical = agreed.value.expected ? feeFound(row, plan.month, said, true).pence : null;
  const now = choice.client?.to === 'known' ? (plan.fees.get(choice.client.orgKey) ?? null) : null;
  const away = choice.client === null || choice.client.to === 'leave';
  const notes = feeNotes(found, agreed.value);
  const change = feeChange(plan, row, choice, said);
  if (change.kind === 'conflict' && change.from !== null)
    notes.unshift(
      change.by === 'you'
        ? `You gave ${exact(change.from)}.`
        : change.by === 'sum'
          ? `Its fees come to ${exact(change.from)} together, as you said. Using this one replaces them all.`
          : `Another import gave ${exact(change.from)}.`,
    );
  if (change.kind === 'conflict' && change.from === null) notes.unshift('You took its fee away.');
  if (change.kind === 'end') notes.unshift('Nothing is charged for it now.');
  if (beside.length > 0)
    notes.unshift(
      `The same client as ${beside.map((r) => r.found.name).join(' and ')}${beside.some((r) => r.found.name === found.name) ? ', on another line' : ''}. ${
        choice.client?.to === 'known' && joinedSince([row, ...beside], choice.client.orgKey)
          ? 'You joined them before, and said then how their fees count.'
          : 'Fees you use for them are added together.'
      }`,
    );
  const about = [found.type, found.company && `No. ${found.company}`, why(row)].filter(Boolean);
  const isSame = change.kind === 'same';
  return (
    <tr>
      <th scope="row">
        <div className="import-text">{found.name}</div>
        {about.length > 0 && <div className="client-sub">{about.join(' · ')}</div>}
      </th>
      <td>
        <WhoSelect plan={plan} row={row} choice={choice} onChange={onClient} />
      </td>
      <td>
        {change.kind === 'end' ? (
          <select
            aria-label={`Fee for ${found.name}`}
            value={choice.fee ? 'fee' : 'no'}
            onChange={(e) => onChange({ ...choice, fee: e.target.value === 'fee' })}
          >
            <option value="no">Keep {exact(change.from)}</option>
            <option value="fee">End {exact(change.from)}</option>
          </select>
        ) : agreed.pence === null && typical === null ? (
          <span className="muted">
            {now?.pence != null ? `${exact(now.pence)} a month, kept` : 'Fee not known'}
          </span>
        ) : (
          <select
            aria-label={`Fee for ${found.name}`}
            disabled={away}
            value={!choice.fee ? (isSame ? 'fee' : 'no') : choice.expected ? 'expected' : 'fee'}
            onChange={(e) =>
              onChange({
                ...choice,
                fee: e.target.value !== 'no',
                expected: e.target.value === 'expected',
              })
            }
          >
            {agreed.pence !== null && (
              <option value="fee">
                {exact(agreed.pence)} a month{agreed.part ? ', as far as is known' : ''}
              </option>
            )}
            {typical !== null && typical !== agreed.pence && (
              <option value="expected">{exact(typical)} a month, with usual quantities</option>
            )}
            {!isSame && (
              <option value="no">
                {now?.pence != null ? `Keep ${exact(now.pence)}` : 'Do not use a fee'}
              </option>
            )}
          </select>
        )}
        {notes.map((n) => (
          <div key={n} className="client-sub">
            {n}
          </div>
        ))}
      </td>
    </tr>
  );
}

export function Review({
  plan,
  services,
  firstSaid,
  busy,
  onBack,
  onConfirm,
}: {
  plan: ImportPlan;
  services: ServiceName[];
  firstSaid: ServiceChoices;
  busy: boolean;
  onBack: () => void;
  onConfirm: (choices: ReadonlyMap<string, Choice>, said: ServiceChoices, endFees: boolean) => void;
}) {
  const [said, setSaid] = useState(firstSaid);
  const [endFees, setEndFees] = useState(false);
  const first = useMemo(() => firstChoices(plan, firstSaid), [plan, firstSaid]);
  const [choices, setChoices] = useState<ReadonlyMap<string, Choice>>(first);
  const together = useMemo(() => shared(plan, choices), [plan, choices]);
  const besideOf = (row: Row) => {
    const client = choices.get(row.id)?.client;
    const rows = client?.to === 'known' ? together.get(client.orgKey) : undefined;
    return rows?.filter((r) => r.id !== row.id) ?? [];
  };
  const gone = useMemo(() => stillGone(plan, choices), [plan, choices]);
  // Where each client was put at first, so that none moves while it is being answered.
  const groups = useMemo(() => {
    const out = new Map<Group, Row[]>();
    for (const row of plan.rows) {
      const choice = first.get(row.id) as Choice;
      const g = groupOf(plan, row, choice, feeChange(plan, row, choice, firstSaid), firstSaid);
      out.set(g, [...(out.get(g) ?? []), row]);
    }
    return out;
  }, [plan, first, firstSaid]);
  const vatUnknown = plan.rows.some((r) =>
    r.found.terms.some((t) => t.state === 'active' && t.vat === 'unknown' && t.pence),
  );
  const [open, setOpen] = useState<Set<Group>>(
    () =>
      new Set(
        GROUPS.flatMap(({ id }) =>
          id === 'check' || (id !== 'left' && id !== 'same' && (groups.get(id)?.length ?? 0) <= 12)
            ? [id]
            : [],
        ),
      ),
  );
  const [shown, setShown] = useState<Partial<Record<Group, number>>>({});

  /** Every service with a price, most clients first. */
  const named = useMemo(() => {
    const by = new Map<string, { name: string; clients: Set<string> }>();
    for (const r of plan.rows)
      if (r.found.state === 'active')
        for (const t of r.found.terms)
          if (t.name && !t.pack?.whole && t.frequency !== 'one-off') {
            const k = serviceKey(t.name);
            const s = by.get(k) ?? { name: t.name, clients: new Set() };
            s.clients.add(r.id);
            by.set(k, s);
          }
    return [...by].sort((a, b) => b[1].clients.size - a[1].clients.size);
  }, [plan]);
  const [everyService, setEveryService] = useState(false);
  const unplaced = named.filter(([, s]) => serviceOf(s.name, firstSaid) === null);
  const listed = everyService ? named : unplaced;

  const all = [...choices.values()];
  const bring = all.filter((c) => c.client && c.client.to !== 'leave').length;
  const fees = plan.rows.filter((r) => {
    const c = choices.get(r.id) as Choice;
    if (!c.fee || !c.client || c.client.to === 'leave') return false;
    const change = feeChange(plan, r, c, said);
    return change.kind !== 'unknown' && change.kind !== 'same';
  }).length;
  const waiting = all.filter((c) => c.client === null).length;
  const active = plan.rows.filter((r) => r.found.state === 'active');
  const ready = active.filter((r) => {
    const f = feeFound(r, plan.month, said, false);
    return f.pence !== null && !f.part;
  }).length;
  const similar = (groups.get('check') ?? []).filter(
    (r) =>
      r.match.kind === 'unsure' && r.match.why === 'similar' && choices.get(r.id)?.client === null,
  );
  const differing = (groups.get('check') ?? []).filter((r) => {
    const c = choices.get(r.id) as Choice;
    const change = feeChange(plan, r, c, said);
    return change.kind === 'conflict' && !change.part && !c.fee;
  });
  const month = new Date(`${plan.month}-15T12:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <>
      <h1 className="page-title">Check your clients</h1>
      {plan.source.practice && <p className="hint">From {sourceName(plan.source)}</p>}
      <section className="strip" aria-label="What was found">
        <div className="hairlines found">
          {[
            ['Clients found', plan.rows.length],
            ['With a fee', ready],
            ['Fee not certain', active.length - ready],
            ['For you to check', groups.get('check')?.length ?? 0],
          ].map(([label, n]) => (
            <div key={label}>
              <span className="label quiet">{label}</span>
              <span className="figure">{n?.toLocaleString('en-GB')}</span>
            </div>
          ))}
        </div>
      </section>
      <p className="quiet-line">
        Nothing is changed until you confirm. Fees apply from {month}. Earlier months keep a fee
        they already had.
        {vatUnknown && ' Where nothing says whether a price has VAT in it, it is used as written.'}
      </p>
      {plan.issues.length > 0 && (
        <section className="card setting" aria-labelledby="issues">
          <h2 id="issues">In the {readFrom(plan.source.source)}</h2>
          <ul className="issues">
            {plan.issues.map((i) => (
              <li key={i.kind}>
                <details>
                  <summary>{ISSUE_WORDS[i.kind](i.where.length)}.</summary>
                  <span className="hint">
                    {i.where.slice(0, 30).join('; ')}
                    {i.where.length > 30 && ` and ${i.where.length - 30} more`}
                  </span>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      {named.length > 0 && (
        <section className="card setting" aria-labelledby="services">
          <h2 id="services">Your services</h2>
          <span className="hint">
            {unplaced.length === 0
              ? 'Mirror knows what each of your services is.'
              : 'Say what each of these is, and Mirror can set its fee against the time spent on it. You can leave any.'}
          </span>
          {listed.map(([k, s]) => (
            <label key={k} className="setting-row service">
              <span>
                {s.name} <span className="muted">{count(s.clients.size, 'client')}</span>
              </span>
              <select
                value={serviceOf(s.name, said) ?? ''}
                onChange={(e) =>
                  setSaid({ ...said, [k]: (e.target.value || null) as ServiceId | null })
                }
              >
                <option value="">Not one of these</option>
                {services.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {!everyService && named.length > unplaced.length && (
            <button type="button" className="link" onClick={() => setEveryService(true)}>
              Show {count(named.length - unplaced.length, 'service')} Mirror knows
            </button>
          )}
        </section>
      )}

      {GROUPS.map(({ id, title, hint }) => {
        const rows = groups.get(id) ?? [];
        if (rows.length === 0) return null;
        const isOpen = open.has(id);
        const many = shown[id] ?? A_PAGE;
        return (
          <section key={id} className="card setting" aria-label={title}>
            <h2>
              <button
                type="button"
                className="app-group-toggle"
                aria-expanded={isOpen}
                onClick={() => {
                  const next = new Set(open);
                  if (!next.delete(id)) next.add(id);
                  setOpen(next);
                }}
              >
                {title}
                <span className="app-group-count">{rows.length.toLocaleString('en-GB')}</span>
              </button>
            </h2>
            {isOpen && (
              <>
                <span className="hint">{hint}</span>
                {id === 'check' && similar.length > 1 && (
                  <button
                    type="button"
                    className="small-button start"
                    onClick={() => {
                      let next = choices;
                      for (const r of similar)
                        next = withClient(plan, next, r, { to: 'new' }, said);
                      setChoices(next);
                    }}
                  >
                    Add the {similar.length} with only a similar name as new
                  </button>
                )}
                {id === 'check' && differing.length > 1 && (
                  <button
                    type="button"
                    className="small-button start"
                    onClick={() => {
                      const next = new Map(choices);
                      for (const r of differing)
                        next.set(r.id, { ...(next.get(r.id) as Choice), fee: true });
                      setChoices(next);
                    }}
                  >
                    Use the new fee for all {differing.length} that differ
                  </button>
                )}
                <div className="wide-table">
                  <table className="table people">
                    <thead>
                      <tr>
                        <th scope="col">Client</th>
                        <th scope="col">In Mirror</th>
                        <th scope="col">Fee</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, many).map((r) => (
                        <OneRow
                          key={r.id}
                          plan={plan}
                          row={r}
                          choice={choices.get(r.id) as Choice}
                          said={said}
                          beside={besideOf(r)}
                          onClient={(client) =>
                            setChoices(withClient(plan, choices, r, client, said))
                          }
                          onChange={(c) => setChoices(new Map(choices).set(r.id, c))}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
                {rows.length > many && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => setShown({ ...shown, [id]: many + 100 })}
                  >
                    Show {Math.min(100, rows.length - many)} more
                  </button>
                )}
              </>
            )}
          </section>
        );
      })}

      {gone.length > 0 && (
        <section className="card setting" aria-labelledby="gone">
          <h2 id="gone">No longer there</h2>
          <span className="hint">
            {gone
              .slice(0, 12)
              .map((e) => e.found.name)
              .join(', ')}
            {gone.length > 12 && ` and ${gone.length - 12} more`}. They stay in Mirror with the time
            spent on them.
          </span>
          <label className="check">
            <input
              type="checkbox"
              checked={endFees}
              onChange={(e) => setEndFees(e.target.checked)}
            />
            End the fees this import gave them, from {month}
          </label>
        </section>
      )}

      <div className="next stick">
        <button type="button" className="button quiet-button" disabled={busy} onClick={onBack}>
          Cancel
        </button>
        {waiting > 0 && <span className="hint">{count(waiting, 'client')} not answered</span>}
        <button
          type="button"
          className="button"
          disabled={busy || (bring === 0 && !endFees)}
          onClick={() => onConfirm(choices, said, endFees)}
        >
          {busy
            ? 'Saving'
            : `Confirm ${count(bring, 'client')}${fees > 0 ? ` and ${count(fees, 'fee')}` : ''}`}
        </button>
      </div>
    </>
  );
}
