import type { Selection } from '@mirror/core';
import { useEffect, useState } from 'react';
import { REASON_LABELS } from '../../lib/activities.ts';
import { withdraw } from '../../lib/db.ts';
import { clientText, hoursText, money } from '../../lib/explore.ts';
import { linkClients, type PlanEntry, planEntries } from '../../lib/plan-entries.ts';
import { keepApart, type ProfitMonth } from '../../lib/profit.ts';
import { PROVIDER_LABELS } from '../../lib/summary.ts';
import type { Open, Save } from './useRecords.ts';

const software = (key: string) => {
  const app = key.slice(0, key.indexOf('.'));
  return PROVIDER_LABELS[app] ?? app;
};

/** Two entries that may be one client. Only the person can say, and it can be undone. */
function SameName({ month, a, b, save }: { month: ProfitMonth; a: string; b: string; save: Save }) {
  const feeOf = (key: string) =>
    month.profit.input.clients.find((c) => c.client === key)?.feePence ?? null;
  const [asking, setAsking] = useState(false);
  const [feeA, feeB] = [feeOf(a), feeOf(b)];
  const both = feeA !== null && feeB !== null;
  const link = (fees: 'one' | 'two') => save((db) => linkClients(db, a, b, fees));
  return (
    <li>
      <span>
        {clientText(month, a)} in {software(a)} and {clientText(month, b)} in {software(b)} have the
        same name.{' '}
        {asking
          ? `Both have a fee: ${money(feeA as number)} and ${money(feeB as number)}. Is that one fee entered twice, or two fees?`
          : 'Are they one client?'}
      </span>
      <span className="record-actions">
        {asking ? (
          <>
            <button type="button" className="link" onClick={() => link('one')}>
              One fee
            </button>
            <button type="button" className="link" onClick={() => link('two')}>
              Two fees, add them
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="link"
              onClick={() => (both ? setAsking(true) : link('one'))}
            >
              Yes, count them together
            </button>
            <button
              type="button"
              className="link"
              onClick={() => save((db) => keepApart(db, a, b))}
            >
              No, keep them apart
            </button>
          </>
        )}
      </span>
    </li>
  );
}

/** Where the time came from, what looks wrong with it, and what the person has said about it. */
export function Records({
  month,
  where,
  open: openDb,
  save,
}: {
  month: ProfitMonth;
  where: Selection;
  open: Open;
  save: Save;
}) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  useEffect(() => {
    let current = true;
    (async () => {
      const all = await planEntries(await openDb(), month);
      if (current) setEntries(all);
    })();
    return () => {
      current = false;
    };
  }, [month, openDb]);
  const e = month.evidence;
  const reasons = month.reasons.filter(
    (r) => where.client === undefined || r.client === where.client,
  );
  const lines: [string, string][] = e
    ? [
        ['Measured', hoursText(e.measuredMs)],
        ['Split by you between activities', hoursText(e.splitMs)],
        ['Entered by you', hoursText(e.enteredMs)],
        ...(
          [
            ['Placed with a client by you', e.placedByHandMs],
            ['Filled in by Mirror from your earlier answers', e.filledMs],
            ['Task recognised by smart mode', e.recognisedMs],
            ['Without keyboard or mouse use', e.quietMs],
            ['With no client yet', e.toCheckMs],
            ['Left out by you', e.excludedMs],
            ['Measured time your own entries replaced', e.replacedMs],
            ['Entered twice for the same moment, counted once', e.overlapMs],
          ] as [string, number][]
        ).flatMap(([label, ms]): [string, string][] =>
          ms >= 60_000 ? [[label, hoursText(ms)]] : [],
        ),
        ['Working days measured', `${e.daysRecorded} of ${e.workingDays}`],
      ]
    : [];
  const same = month.issues.filter((i) => i.kind === 'same-name');
  return (
    <div className="records">
      {same.length > 0 && (
        <ul className="record-list">
          {same.map((i) => (
            <SameName key={`${i.a}|${i.b}`} month={month} a={i.a} b={i.b} save={save} />
          ))}
        </ul>
      )}
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide' : 'Show'} what these figures are made of
      </button>
      {open && (
        <div className="record-body">
          {lines.length > 0 && (
            <dl className="made-of">
              {lines.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {reasons.length > 0 && (
            <>
              <h3>Reasons given</h3>
              <ul className="record-list">
                {reasons.map((r) => (
                  <li key={`${r.client}|${r.reason}`}>
                    {clientText(month, r.client)}: {REASON_LABELS[r.reason].toLowerCase()},{' '}
                    {r.times === 1 ? 'once' : `${r.times} times`}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>What you have told Mirror</h3>
          {entries.length === 0 ? (
            <p className="cost-sources">
              Splits of fees, services and linked clients are listed here, and each can be undone.
            </p>
          ) : (
            <ul className="record-list">
              {entries.map((x) => (
                <li key={x.id}>
                  <span>{x.text}</span>
                  <button
                    type="button"
                    className="link"
                    aria-label={`Undo: ${x.text}`}
                    onClick={() => save((db) => withdraw(db, [x.id]))}
                  >
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
