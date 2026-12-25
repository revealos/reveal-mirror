import {
  type FeePart,
  figures,
  inForce,
  livePlan,
  nextChange,
  splitFault,
  withParts,
} from '@mirror/core';
import { useEffect, useState } from 'react';
import type { Months } from '../../lib/ask.ts';
import { addFact, allFacts, setFee, setFeeSplit } from '../../lib/db.ts';
import { clientText, money, serviceText } from '../../lib/explore.ts';
import { linksIn, shownAs } from '../../lib/linked.ts';
import { choosable, rowsIn, withheld } from '../../lib/profit.ts';
import type { Open, Save } from './useRecords.ts';

type Unit = 'pounds' | 'percent';

const read = (text: string): number | null => {
  const cleaned = text.replace(/[£%,\s]/g, '');
  if (cleaned === '') return 0;
  return /^\d+(\.\d{1,2})?$/.test(cleaned) ? Math.round(Number(cleaned) * 100) : null;
};

const monthName = (key: string) =>
  new Date(`${key}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** Divides one client's fee between services, showing what it does before anything is saved. */
export function SplitEditor({
  client,
  months,
  open,
  save,
  onClose,
}: {
  client: string;
  months: Months;
  open: Open;
  save: Save;
  onClose: () => void;
}) {
  const { now } = months;
  const terms = now.profit.input.clients.find((c) => c.client === client);
  const parts = terms?.parts ?? null;
  const fee = terms?.feePence ?? null;
  const [unit, setUnit] = useState<Unit>(
    parts?.length && parts.every((p) => 'share' in p) ? 'percent' : 'pounds',
  );
  const asUnit = (p: FeePart, to: Unit) => {
    const value =
      to === 'pounds'
        ? 'pence' in p
          ? p.pence
          : Math.round((p.share * (fee ?? 0)) / 10_000)
        : 'share' in p
          ? p.share
          : fee
            ? Math.round((p.pence * 10_000) / fee)
            : 0;
    return String(value / 100);
  };
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries((parts ?? []).map((p) => [p.service, asUnit(p, unit)])),
  );
  const [adding, setAdding] = useState('');
  const [until, setUntil] = useState<string | null>(null);

  useEffect(() => {
    // The next month with a split of its own keeps it.
    let current = true;
    (async () => {
      const db = await open();
      const facts = await allFacts(db);
      const links = linksIn(facts);
      const splits = livePlan(facts).flatMap((f) =>
        f.kind === 'fee-split' && shownAs(links, f.orgKey) === client ? [f] : [],
      );
      const next = nextChange(splits, null, now.monthKey);
      if (current) setUntil(next && inForce(splits, next) ? next : null);
    })();
    return () => {
      current = false;
    };
  }, [client, now.monthKey, open]);

  const worked = new Set(rowsIn(now, 'service', { client }).map((r) => r.key));
  const listed = choosable(now).filter(
    (s) =>
      worked.has(s.id) ||
      draft[s.id] !== undefined ||
      ['bookkeeping', 'payroll', 'accounts', 'tax', 'advisory'].includes(s.id),
  );
  const values = listed.map((s) => ({ service: s.id, value: read(draft[s.id] ?? '') }));
  const wrong = values.some((v) => v.value === null);
  const next: FeePart[] = values.flatMap(({ service, value }) =>
    value ? [unit === 'pounds' ? { service, pence: value } : { service, share: value }] : [],
  );
  const sum = next.reduce((s, p) => s + ('pence' in p ? p.pence : p.share), 0);
  // Without a package fee, amounts for each service make up the fee.
  const making = fee === null && unit === 'pounds' && sum > 0;
  const whole = making ? sum : fee;
  const fault = whole === null ? null : splitFault(next, whole);
  const left = whole === null ? null : unit === 'pounds' ? whole - sum : 10_000 - sum;
  const usable = !wrong && whole !== null && fault === null;

  const after = usable && !making ? withParts(now.profit, client, next) : null;
  // The practice total has no figures for one client's services, so none are worked out here.
  const changed =
    after && withheld(now, { client }, 'service') === null
      ? listed.flatMap((s) => {
          const a = figures(now.profit, { client, service: s.id });
          const b = figures(after, { client, service: s.id });
          return a.contributionPence === b.contributionPence && a.feePence === b.feePence
            ? []
            : [{ id: s.id, a: a.contributionPence, b: b.contributionPence }];
        })
      : [];
  const total = after && figures(after, { client }).contributionPence;
  const practice = after && figures(after).contributionPence;

  const commit = async () => {
    if (!usable) return;
    await save(async (db) => {
      if (making) await setFee(db, client, sum, now.monthKey);
      await setFeeSplit(db, client, next.length ? next : null, now.monthKey);
    });
    onClose();
  };
  const addService = () => {
    const name = adding.trim().slice(0, 40);
    if (!name) return;
    const known = choosable(now).find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (known) {
      setAdding('');
      setDraft({ ...draft, [known.id]: draft[known.id] ?? '' });
      return;
    }
    const service = `own-${crypto.randomUUID().slice(0, 8)}`;
    setAdding('');
    setDraft({ ...draft, [service]: '' });
    save((db) =>
      addFact(db, { kind: 'service-name', id: crypto.randomUUID(), ts: Date.now(), service, name }),
    );
  };

  return (
    <fieldset className="split">
      <legend>
        {fee === null
          ? `What ${clientText(now, client)} pays for each service a month`
          : `How ${clientText(now, client)}’s ${money(fee)} a month divides`}
      </legend>
      {fee !== null && (
        <div className="split-unit">
          {(['pounds', 'percent'] as Unit[]).map((u) => (
            <label key={u}>
              <input
                type="radio"
                name={`unit-${client}`}
                checked={unit === u}
                onChange={() => {
                  setDraft({
                    ...Object.fromEntries(Object.keys(draft).map((k) => [k, ''])),
                    ...Object.fromEntries(next.map((p) => [p.service, asUnit(p, u)])),
                  });
                  setUnit(u);
                }}
              />
              {u === 'pounds' ? 'Pounds' : 'Percentages'}
            </label>
          ))}
        </div>
      )}
      <div className="split-rows">
        {listed.map((s) => (
          <label key={s.id}>
            <span>{s.name}</span>
            <span className="split-box">
              {unit === 'pounds' && '£'}
              <input
                className="cell-input money"
                inputMode="decimal"
                aria-invalid={read(draft[s.id] ?? '') === null}
                value={draft[s.id] ?? ''}
                onChange={(e) => setDraft({ ...draft, [s.id]: e.target.value })}
              />
              {unit === 'percent' && '%'}
            </span>
          </label>
        ))}
        <label>
          <span>Another service</span>
          <span className="split-box">
            <input
              className="cell-input"
              placeholder="Its name"
              maxLength={40}
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addService()}
            />
            <button type="button" className="link" disabled={!adding.trim()} onClick={addService}>
              Add
            </button>
          </span>
        </label>
      </div>
      <p className="split-left" role="status">
        {wrong
          ? 'Amounts need to be numbers, such as 400 or 37.50.'
          : making
            ? `These make a fee of ${money(sum)} a month.`
            : left === null
              ? 'Enter an amount for each service.'
              : left < 0
                ? `That is ${unit === 'pounds' ? money(-left) : `${-left / 100}%`} more than the fee. Take some off to save it.`
                : left === 0
                  ? 'All of the fee is split.'
                  : `${unit === 'pounds' ? money(left) : `${left / 100}%`} is not split, and stays shown that way.`}
      </p>
      {changed.length > 0 && (
        <div className="split-preview">
          <p>
            <strong>What this changes in {now.title}</strong>
          </p>
          <ul>
            {changed.map((c) => (
              <li key={c.id}>
                {serviceText(now, c.id)}: {c.a === null ? 'not known' : money(c.a)} to{' '}
                {c.b === null ? 'not known' : c.b === 0 ? '£0, breaking even' : money(c.b)}
              </li>
            ))}
          </ul>
          {total !== null && (
            <p>
              {clientText(now, client)} stays at {money(total)}
              {practice !== null && ` and the practice at ${money(practice)}`}. Changing the split
              moves a loss from one service to another. It doesn’t earn another pound.
            </p>
          )}
        </div>
      )}
      <p className="cost-sources">
        This applies from {monthName(now.monthKey)}
        {until ? ` until ${monthName(until)}, which has its own split` : ' on'}. Earlier months keep
        the split they had. Only you can say what a fee is for, so Mirror never divides one by
        hours.
      </p>
      <div className="split-actions">
        <button type="button" className="small-button dark" disabled={!usable} onClick={commit}>
          Save
        </button>
        <button type="button" className="small-button" onClick={onClose}>
          Cancel
        </button>
        {parts && (
          <button
            type="button"
            className="link"
            onClick={async () => {
              await save((db) => setFeeSplit(db, client, null, now.monthKey));
              onClose();
            }}
          >
            Stop splitting this fee
          </button>
        )}
      </div>
    </fieldset>
  );
}
