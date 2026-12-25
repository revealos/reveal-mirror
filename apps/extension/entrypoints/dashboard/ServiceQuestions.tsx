import type { Selection, ServiceId } from '@mirror/core';
import { useState } from 'react';
import { addFact } from '../../lib/db.ts';
import { clientText, hoursText } from '../../lib/explore.ts';
import { choosable, type ProfitMonth } from '../../lib/profit.ts';
import { WORKFLOW_LABELS } from '../../lib/summary.ts';
import type { Save } from './useRecords.ts';

/**
 * Time whose task doesn't settle which service it was for. All of it can be answered in one go;
 * anything left alone stays without a service, and nothing needs answering visit by visit.
 */
export function ServiceQuestions({
  month,
  where,
  save,
}: {
  month: ProfitMonth;
  where: Selection;
  save: Save;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [some, setSome] = useState<Record<string, string>>({});
  const only = typeof where.client === 'string' ? where.client : null;
  const questions = month.questions
    .map((q) =>
      only === null
        ? q
        : {
            ...q,
            clients: q.clients.filter((c) => c === only),
            ms: q.byClient[only] ?? 0,
          },
    )
    .filter((q) => q.ms > 0);
  const ms = questions.reduce((s, q) => s + q.ms, 0);
  if (ms < 60_000) return null;
  const picks = questions.flatMap((q) => {
    const service = chosen[q.workflow] ?? q.suggested;
    if (!service) return [];
    // Hours can only be given for one client, whose box is then on screen.
    const hours = only === null ? 0 : Number(some[q.workflow] || 0);
    return [{ q, service: service as ServiceId, ms: hours > 0 ? hours * 3_600_000 : null }];
  });
  return (
    <div className="ask-services">
      <p className="cost-sources">
        {hoursText(ms)} {only ? `for ${clientText(month, only)} ` : ''}has no service, because its
        task could be part of more than one.{' '}
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Say what it was for'}
        </button>
      </p>
      {open && (
        <>
          <ul className="service-list">
            {questions.map((q) => (
              <li key={q.workflow}>
                <span>
                  <strong>{WORKFLOW_LABELS[q.workflow] ?? q.workflow}</strong> · {hoursText(q.ms)}
                  {only === null &&
                    ` · ${q.clients.length === 1 ? clientText(month, q.clients[0] as string) : `${q.clients.length} clients`}`}
                </span>
                <select
                  aria-label={`Service for ${WORKFLOW_LABELS[q.workflow] ?? q.workflow}`}
                  value={chosen[q.workflow] ?? q.suggested ?? ''}
                  onChange={(e) => setChosen({ ...chosen, [q.workflow]: e.target.value })}
                >
                  <option value="">Not sure, leave it</option>
                  {choosable(month).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {q.suggested === s.id ? ' (likely)' : ''}
                    </option>
                  ))}
                </select>
                {only !== null && (
                  <label>
                    Only{' '}
                    <input
                      className="cell-input hours-input"
                      inputMode="decimal"
                      placeholder="all"
                      aria-label={`Hours of ${WORKFLOW_LABELS[q.workflow] ?? q.workflow} to give this service, or empty for all`}
                      value={some[q.workflow] ?? ''}
                      onChange={(e) =>
                        setSome({ ...some, [q.workflow]: e.target.value.replace(/[^\d.]/g, '') })
                      }
                    />{' '}
                    hours
                  </label>
                )}
              </li>
            ))}
          </ul>
          <div className="split-actions">
            <button
              type="button"
              className="small-button dark"
              disabled={picks.length === 0}
              onClick={async () => {
                await save(async (db) => {
                  for (const p of picks)
                    await addFact(db, {
                      kind: 'service',
                      id: crypto.randomUUID(),
                      ts: Date.now(),
                      orgKey: only,
                      workflow: p.q.workflow,
                      activity: null,
                      service: p.service,
                      from: month.monthKey,
                      // A number of hours is about this month's hours only.
                      to: p.ms === null ? null : month.monthKey,
                      ms: p.ms,
                    });
                });
                setChosen({});
                setSome({});
                setOpen(false);
              }}
            >
              Save {picks.length || ''}
            </button>
            <span className="cost-sources">
              Applies to {only ? clientText(month, only) : 'every client'} from {month.title} on,
              and can be undone below. To say it for one client, show only that client first.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
