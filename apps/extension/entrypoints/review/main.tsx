import '../../lib/fonts.css';
import '../../lib/theme.css';
import '../report/report.css';
import './review.css';
import type { Activity } from '@mirror/core';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { activityLabel } from '../../lib/activities.ts';
import { type MirrorDB, openMirrorDB, practiceZone } from '../../lib/db.ts';
import { pageUrl } from '../../lib/links.ts';
import { Lockup, Mark } from '../../lib/Mark.tsx';
import { monthKeyOf } from '../../lib/practice.ts';
import {
  actionsFor,
  beforeAndAfter,
  buildReview,
  type Review,
  type ReviewAction,
  type ReviewJob,
  removeAction,
  reviewActions,
  saveAction,
} from '../../lib/review.ts';
import { minutes } from '../../lib/summary.ts';

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const SHORT = new Intl.DateTimeFormat('en-GB', { month: 'short' });
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const mid = (key: string) => new Date(`${key}-15T12:00:00Z`);
const monthName = (key: string) => MONTH.format(mid(key));

function requested(): string | null {
  const m = new URLSearchParams(location.search).get('month');
  return m && /^\d{4}-\d{2}$/.test(m) ? m : null;
}

function JobRow({
  job,
  month,
  actions,
  zone,
}: {
  job: ReviewJob;
  month: string;
  actions: ReviewAction[];
  zone: string;
}) {
  const done = actions.find((a) => a.client === job.key && a.status === 'done' && a.done);
  const change =
    done?.done !== undefined
      ? beforeAndAfter([...job.history, { month, ms: job.ms }], monthKeyOf(done.done, zone))
      : null;
  const activities = Object.entries(job.byActivity).sort((a, b) => b[1] - a[1]);
  return (
    <tbody className="job">
      <tr>
        <th scope="row">{job.name}</th>
        <td className="num">{job.budgetMs === null ? '—' : minutes(job.budgetMs)}</td>
        <td className="num">{minutes(job.ms)}</td>
        <td className="num">{job.revisits}</td>
        <td>{job.flags.join(' · ')}</td>
      </tr>
      <tr className="job-more">
        <td colSpan={5}>
          <p className="next">{job.next}</p>
          {job.paperwork && (
            <p className="paperwork">
              Missing paperwork keeps coming up for this client.{' '}
              <a href={pageUrl('reveal')} target="_blank" rel="noreferrer">
                Look at retrieval for this client
              </a>
              , or ask for paperwork on a set day each month, or give the client one place to send
              it.
            </p>
          )}
          <details>
            <summary>What this is based on</summary>
            <ul>
              <li>
                Time by activity:{' '}
                {activities
                  .map(([a, ms]) => `${activityLabel(a as Activity)} ${minutes(ms)}`)
                  .join(', ')}
                .
              </li>
              <li>
                {job.budgetMs === null
                  ? 'No budget is set for this client on this computer.'
                  : `Budget for the period: ${minutes(job.budgetMs)}, from the budget set on this computer.`}
              </li>
              <li>
                Return visits: {job.revisits}, counting each sitting after a person’s first on the
                client that month, where the break was over 30 minutes.
              </li>
              <li>
                Reasons given when returning to the work:{' '}
                {Object.keys(job.reasons).length ? job.flags.at(-1) : 'none'}.
              </li>
              {job.history.length > 0 && (
                <li>
                  Earlier months:{' '}
                  {job.history
                    .map((h) => `${SHORT.format(mid(h.month))} ${minutes(h.ms)}`)
                    .join(', ')}
                  .
                </li>
              )}
              {change && done?.done !== undefined && (
                <li>
                  Since “{done.decision}” was done on {DAY.format(done.done)}:{' '}
                  {minutes(change.after)} a month, against {minutes(change.before)} a month before.
                </li>
              )}
            </ul>
          </details>
        </td>
      </tr>
    </tbody>
  );
}

function Actions({
  db,
  review,
  actions,
  onChange,
}: {
  db: () => Promise<MirrorDB>;
  review: Review;
  actions: ReviewAction[];
  onChange: () => Promise<void>;
}) {
  const [client, setClient] = useState(review.jobs[0]?.key ?? '');
  const [decision, setDecision] = useState('');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState('');
  const names = new Map(review.jobs.map((j) => [j.key, j.name]));
  return (
    <section className="actions">
      <h2>Actions</h2>
      {actions.length ? (
        <table className="rtable">
          <thead>
            <tr>
              <th scope="col">Done</th>
              <th scope="col">Decision</th>
              <th scope="col">Client</th>
              <th scope="col">Who</th>
              <th scope="col">Due</th>
              <th scope="col" className="no-print">
                <span className="visually-hidden">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {actions.map((a) => (
              <tr key={a.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Done: ${a.decision}`}
                    checked={a.status === 'done'}
                    onChange={async (e) => {
                      const doneNow = e.target.checked;
                      await saveAction(
                        await db(),
                        doneNow
                          ? { ...a, status: 'done', done: Date.now() }
                          : { ...a, status: 'open', done: undefined },
                      );
                      await onChange();
                    }}
                  />
                </td>
                <td>{a.decision}</td>
                <td>{names.get(a.client) ?? 'Another client'}</td>
                <td>{a.owner || '—'}</td>
                <td>{a.due ? DAY.format(new Date(`${a.due}T12:00:00Z`)) : '—'}</td>
                <td className="no-print">
                  <button
                    type="button"
                    className="link"
                    onClick={async () => {
                      await removeAction(await db(), a.id);
                      await onChange();
                    }}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="note">
          No actions yet. Decisions you write down here carry into later reviews until done.
        </p>
      )}
      {review.jobs.length > 0 && (
        <form
          className="action-form no-print"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!decision.trim() || !client) return;
            await saveAction(await db(), {
              id: crypto.randomUUID(),
              client,
              decision: decision.trim().slice(0, 200),
              owner: owner.trim().slice(0, 80),
              due,
              status: 'open',
              created: Date.now(),
            });
            setDecision('');
            setOwner('');
            setDue('');
            await onChange();
          }}
        >
          <label>
            Client
            <select name="client" value={client} onChange={(e) => setClient(e.target.value)}>
              {review.jobs.map((j) => (
                <option key={j.key} value={j.key}>
                  {j.name}
                </option>
              ))}
            </select>
          </label>
          <label className="wide">
            Decision
            <input
              name="decision"
              value={decision}
              maxLength={200}
              onChange={(e) => setDecision(e.target.value)}
            />
          </label>
          <label>
            Who
            <input
              name="who"
              value={owner}
              maxLength={80}
              onChange={(e) => setOwner(e.target.value)}
            />
          </label>
          <label>
            Due
            <input name="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <button type="submit" className="button" disabled={!decision.trim()}>
            Add action
          </button>
        </form>
      )}
      <p className="note no-print">Actions are kept on this computer only.</p>
    </section>
  );
}

function ReviewPage() {
  const [month, setMonth] = useState<string | null>(requested());
  const [review, setReview] = useState<Review | null | undefined>(undefined);
  const [actions, setActions] = useState<ReviewAction[]>([]);
  const [zone, setZone] = useState('Europe/London');
  const db = useCallback(() => openMirrorDB(), []);

  const load = useCallback(async () => {
    const d = await db();
    const z = await practiceZone(d);
    const r = await buildReview(d, month, Date.now());
    const all = await reviewActions(d);
    d.close();
    setZone(z);
    setReview(r);
    setActions(r ? actionsFor(all, r.month, (ts) => monthKeyOf(ts, z)) : []);
    if (r) document.title = `Practice review, ${monthName(r.month)}`;
  }, [db, month]);
  useEffect(() => {
    load();
  }, [load]);

  if (review === undefined) return null;
  if (review === null) {
    return (
      <article className="sheet">
        <p className="lede">
          The practice review is for the practice owner. It appears once this Mirror runs a practice
          and has added up a month: start a practice in Settings.
        </p>
      </article>
    );
  }
  const asOf = review.asOf ? DAY.format(review.asOf) : 'not yet';
  return (
    <>
      <div className="toolbar">
        <label>
          Month
          <select value={review.month} onChange={(e) => setMonth(e.target.value)}>
            {review.months.map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="button" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </div>
      <article className="sheet">
        <header className="report-head">
          <div>
            <span className="label">
              Practice review · from {review.contributors}{' '}
              {review.contributors === 1 ? 'Mirror' : 'Mirrors'}, as of {asOf}
            </span>
            <h1>
              {monthName(review.month)}
              {review.current ? ' so far' : ''}
            </h1>
          </div>
          <Lockup size="large" byline />
        </header>

        <dl className="stats">
          <div>
            <dt>Client time</dt>
            <dd>{minutes(review.ms)}</dd>
          </div>
          <div>
            <dt>Clients</dt>
            <dd>{review.clients}</dd>
          </div>
          <div>
            <dt>Over budget</dt>
            <dd>{review.overBudget.jobs}</dd>
          </div>
          <div>
            <dt>Time over budget</dt>
            <dd>{review.overBudget.ms ? minutes(review.overBudget.ms) : '—'}</dd>
          </div>
        </dl>

        <p className="lede">
          {review.jobs.length
            ? `${review.jobs.length} ${review.jobs.length === 1 ? 'client needs' : 'clients need'} a look: over budget, returned to often, or with reasons given for going back to the work.`
            : 'No client is over budget, returned to often, or has reasons given for going back to the work.'}
          {review.current ? ' Budgets are counted for the part of the month so far.' : ''}
        </p>

        {review.jobs.length > 0 && (
          <section>
            <h2>Needing attention</h2>
            <table className="rtable review-table">
              <thead>
                <tr>
                  <th scope="col">Client</th>
                  <th scope="col" className="num">
                    Budget
                  </th>
                  <th scope="col" className="num">
                    Actual
                  </th>
                  <th scope="col" className="num">
                    Return visits
                  </th>
                  <th scope="col">Why it is listed</th>
                </tr>
              </thead>
              {review.jobs.map((job) => (
                <JobRow
                  key={job.key}
                  job={job}
                  month={review.month}
                  actions={actions}
                  zone={zone}
                />
              ))}
            </table>
          </section>
        )}

        <Actions db={db} review={review} actions={actions} onChange={load} />

        <section className="method">
          <h2>How this is worked out</h2>
          <p>
            From the practice total on this computer: client time, return visits and reasons given,
            added up across {review.contributors} {review.contributors === 1 ? 'Mirror' : 'Mirrors'}
            , with no figure for any one person. Budgets, client names and actions are this
            computer’s own. In a small practice, or for a client one person works on, a figure can
            still say something about that person.
          </p>
        </section>

        <footer className="report-foot">
          <span className="foot-maker">
            <span className="foot-mark">
              <Mark width={11} />
            </span>
            Mirror by Reveal
          </span>
          <span>Produced on this computer; nothing on this page has been sent anywhere.</span>
          <span>Generated {DAY.format(Date.now())}</span>
        </footer>
      </article>
    </>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ReviewPage />
    </StrictMode>,
  );
}
