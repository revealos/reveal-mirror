import {
  APP_GROUP_NAMES,
  APP_GROUPS,
  CHANGE_TYPES,
  type ChangeType,
  elsewhere,
  type ImpactPlan,
  isSharedTarget,
  isSoftware,
  type Marked,
  outcomeAbout,
  outcomePath,
  PROVIDERS,
  readyOn,
  type Traits,
  targetsFor,
  windowsOf,
} from '@mirror/core';
import { type FormEvent, useState } from 'react';
import { activityLabel } from '../../lib/activities.ts';
import type { MirrorDB } from '../../lib/db.ts';
import { percent } from '../../lib/economics.ts';
import {
  type AppTime,
  amountText,
  appTime,
  CAVEAT_TEXT,
  changeMeasure,
  impactLine,
  type Measure,
  type Measurement,
  type OwnerAnswer,
  relativeText,
  STOP_TEXT,
  startMeasure,
  targetCalled,
  targetLabel,
} from '../../lib/impact.ts';
import type { PracticeHistory } from '../../lib/metrics.ts';
import type { ReviewAction } from '../../lib/review.ts';
import { minutes, PROVIDER_LABELS } from '../../lib/summary.ts';
import { CHANGE_LABELS } from '../../lib/taking-part-words.ts';
import { MarkedQuestion, monthName, sampleText } from './Compare.tsx';
import type { PeerData } from './usePeerData.ts';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const LOOK_AGAIN_MS = 30 * 86_400_000;
const WHOLE = 'all';
const isLikely = (date: string) => /^20\d\d-\d\d-\d\d$/.test(date);

const day = (iso: string) => DAY.format(new Date(`${iso}T12:00:00Z`));
/** "August and September 2026". */
function monthsText(months: readonly string[]): string {
  const [first, last] = [months[0] as string, months.at(-1) as string];
  return first === last ? monthName(first) : `${monthName(first)} to ${monthName(last)}`;
}

function ApplicationSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose</option>
        {APP_GROUPS.map((group) => (
          <optgroup key={group} label={APP_GROUP_NAMES[group]}>
            {PROVIDERS.filter((p) => p.group === group).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/** Sets up measuring one action. The months before it are kept as soon as it is saved. */
function MeasureForm({
  db,
  action,
  names,
  history,
  onDone,
}: {
  db: () => Promise<MirrorDB>;
  action: ReviewAction;
  names: { key: string; name: string }[];
  history: PracticeHistory;
  onDone: () => void;
}) {
  const [change, setChange] = useState<ChangeType>('process');
  const [startedOn, setStartedOn] = useState('');
  const [settledOn, setSettledOn] = useState('');
  const [scope, setScope] = useState<'all' | 'one' | 'some'>(action.client ? 'one' : 'all');
  const [chosen, setChosen] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const [months, setMonths] = useState<1 | 2 | 3>(3);
  const [reviewOn, setReviewOn] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const software = isSoftware(change);
  const tools = {
    ...(change !== 'software_added' && from ? { from } : {}),
    ...(change !== 'software_removed' && to ? { to } : {}),
  };
  const one = names.find((n) => n.key === action.client);
  const alone = history.months.every((m) => m.contributors === 1 && m.mine);
  const targets = targetsFor(change, tools, alone || scope === 'all');
  const picked = targetCalled(targets, target);
  const plan: ImpactPlan = {
    change,
    startedOn,
    ...(settledOn > startedOn ? { settledOn } : {}),
    clients: scope === 'all' ? 'all' : scope === 'one' ? [action.client] : chosen,
    target: picked,
    ...(software ? { tools } : {}),
    months,
  };
  // A year half typed, or typed as 26, is not a date to compare from yet.
  const windows =
    isLikely(startedOn) && (!settledOn || isLikely(settledOn)) ? windowsOf(plan) : null;
  const held = new Set(history.months.map((m) => m.month));
  const gone = windows?.before.some((m) => m < history.until && !held.has(m)) ?? false;
  const toolsGiven =
    !software ||
    (confirmed &&
      (change === 'software_added' || from !== '') &&
      (change === 'software_removed' || to !== ''));
  const ready = windows !== null && !gone && toolsGiven && (scope !== 'some' || chosen.length > 0);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    const d = await db();
    await startMeasure(d, action.id, { ...plan, reviewOn: reviewOn || readyOn(plan) }, Date.now());
    d.close();
    onDone();
  };

  return (
    <form className="action-form measure-form no-print" onSubmit={save}>
      <h3>Measure the impact of “{action.decision}”</h3>
      <label>
        What changed
        <select value={change} onChange={(e) => setChange(e.target.value as ChangeType)}>
          {CHANGE_TYPES.map((c) => (
            <option key={c} value={c}>
              {CHANGE_LABELS[c]}
            </option>
          ))}
        </select>
      </label>
      {software && change !== 'software_added' && (
        <ApplicationSelect label="Application before" value={from} onChange={setFrom} />
      )}
      {software && change !== 'software_removed' && (
        <ApplicationSelect label="Application after" value={to} onChange={setTo} />
      )}
      <label>
        Date it started
        <input
          type="date"
          required
          value={startedOn}
          onChange={(e) => setStartedOn(e.target.value)}
        />
      </label>
      <label>
        Fully in place, if later
        <input
          type="date"
          min={startedOn}
          value={settledOn}
          onChange={(e) => setSettledOn(e.target.value)}
        />
      </label>
      <label>
        For
        <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
          <option value={WHOLE}>The whole practice</option>
          {action.client && <option value="one">{one?.name ?? 'This client'}</option>}
          <option value="some">Some clients</option>
        </select>
      </label>
      {scope === 'some' && (
        <fieldset className="client-choice">
          <legend>Clients it was for</legend>
          {names.map((n) => (
            <label key={n.key}>
              <input
                type="checkbox"
                checked={chosen.includes(n.key)}
                onChange={(e) =>
                  setChosen(
                    e.target.checked ? [...chosen, n.key] : chosen.filter((k) => k !== n.key),
                  )
                }
              />
              {n.name}
            </label>
          ))}
        </fieldset>
      )}
      <label className="wide">
        What to measure
        <select value={targetLabel(picked)} onChange={(e) => setTarget(e.target.value)}>
          {targets.map((t) => (
            <option key={targetLabel(t)} value={targetLabel(t)}>
              {targetLabel(t)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Months on each side
        <select value={months} onChange={(e) => setMonths(Number(e.target.value) as typeof months)}>
          <option value={3}>3</option>
          <option value={2}>2</option>
          <option value={1}>1</option>
        </select>
      </label>
      <label>
        Look at it on
        <input
          type="date"
          value={reviewOn || (windows ? readyOn(plan) : '')}
          onChange={(e) => setReviewOn(e.target.value)}
        />
      </label>
      {software && (
        <label className="check wide">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          The practice really made this change. Having an application open does not show that.
        </label>
      )}
      {windows && (
        <p className="note wide" role="status">
          {gone
            ? 'Mirror does not hold every month before that date. Choose fewer months, or a later date.'
            : `Compares ${monthsText(windows.before)} with ${monthsText(windows.after)}. ${monthsText(windows.left)} is left out, because the change was under way.`}
        </p>
      )}
      <button type="submit" className="button" disabled={!ready}>
        Start measuring
      </button>
      <button type="button" className="link" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}

/** How much came in on each side, for when the amount of work itself changed. */
function VolumeForm({ m, onSave }: { m: Measure; onSave: (v: Measure['volume']) => void }) {
  const [before, setBefore] = useState(String(m.volume?.before ?? ''));
  const [after, setAfter] = useState(String(m.volume?.after ?? ''));
  return (
    <form
      className="action-form no-print"
      onSubmit={(e) => {
        e.preventDefault();
        const [b, a] = [Number(before), Number(after)];
        onSave(b > 0 && a > 0 ? { before: b, after: a } : undefined);
      }}
    >
      <p className="note wide">
        If you know how many bills, transactions or jobs these clients had in a usual month, Mirror
        can compare time for every hundred.
      </p>
      <label>
        A month before
        <input type="number" min={0} value={before} onChange={(e) => setBefore(e.target.value)} />
      </label>
      <label>
        A month after
        <input type="number" min={0} value={after} onChange={(e) => setAfter(e.target.value)} />
      </label>
      <button type="submit" className="button quiet-button">
        Use these
      </button>
    </form>
  );
}

function ByApplication({ db, m, zone }: { db: () => Promise<MirrorDB>; m: Measure; zone: string }) {
  const [rows, setRows] = useState<AppTime[] | null>(null);
  return (
    <details
      className="more"
      onToggle={async (e) => {
        // Reading months of records takes a moment, so it waits until someone asks.
        if (!e.currentTarget.open || rows) return;
        const d = await db();
        setRows(await appTime(d, m, zone));
        d.close();
      }}
    >
      <summary>Time by application, on this computer only</summary>
      {rows === null ? (
        <p>Adding up…</p>
      ) : rows.length === 0 ? (
        <p>Nothing was measured on this computer for these clients.</p>
      ) : (
        <ul>
          {rows.map((r) => (
            <li key={r.provider}>
              {r.name}: {minutes(r.before)} a month before, {minutes(r.after)} after.
            </li>
          ))}
        </ul>
      )}
      <p>
        This is your own Mirror, and leaves out work your colleagues did and work outside the
        browser. Less time in one application can mean more in another, so look at the whole job
        first.
      </p>
    </details>
  );
}

function Elsewhere({ m, traits, peer }: { m: Measure; traits: Traits | null; peer: PeerData }) {
  if (!peer.on || !traits || !isSharedTarget(m)) return null;
  const about = outcomeAbout(m, traits.mix);
  const found = elsewhere(about.metric, outcomePath({ ...about, relative: null }), peer.releases);
  const change = (n: number) =>
    n === 0 ? 'no change' : `${Math.abs(n)}% ${n < 0 ? 'less' : 'more'}`;
  return (
    <details className="more">
      <summary>What happened elsewhere?</summary>
      {!found ? (
        <p>Not enough comparable practices yet.</p>
      ) : (
        <ul>
          <li>
            {CHANGE_LABELS[m.change]}
            {about.to ? `, to ${PROVIDER_LABELS[about.to]}` : ''}: {change(found.median)} in the
            middle practice, from {sampleText(found.group.practices)} practices.
            {found.middle &&
              ` Half of them are between ${change(found.middle[0])} and ${change(found.middle[1])}.`}
          </li>
          <li>
            {found.unusable === null
              ? 'Practices with no usable result are not in that figure.'
              : `About ${found.unusable}% of the practices that measured this had no usable result, and are not in that figure.`}
          </li>
          {found.group.broadened && (
            <li>Too few made the very same change, so this is a wider group.</li>
          )}
          <li>
            {found.group.period.replace('-H', ', half ')}. Each practice was compared with itself
            first. Results with no change and worse results count like any other.
          </li>
          <li>
            These are practices that chose to take part and to measure a change, so they may not be
            like the rest. Yours may be one of them. It does not say what would happen in yours.
          </li>
        </ul>
      )}
    </details>
  );
}

const answerText = (a: OwnerAnswer): string =>
  typeof a === 'object'
    ? `You will look again after ${DAY.format(a.later)}.`
    : {
        agreed: 'You said this looks right.',
        nothing_changed: 'You said nothing really changed.',
        dismissed: 'You dismissed this.',
      }[a];

function Result({
  db,
  of,
  history,
  traits,
  peer,
  onChange,
  onMarked,
}: {
  db: () => Promise<MirrorDB>;
  of: Measurement;
  history: PracticeHistory;
  traits: Traits | null;
  peer: PeerData;
  onChange: () => Promise<void>;
  onMarked: (month: string, marked: Marked | null) => void;
}) {
  const { action, result: r } = of;
  const m = action.measure;
  const change = async (next: (m: Measure) => Measure | null) => {
    const d = await db();
    await changeMeasure(d, action.id, next);
    d.close();
    await onChange();
  };
  const answer = (owner: OwnerAnswer) => change((x) => ({ ...x, owner }));
  const usable = r.verdict !== 'insufficient';
  const early = r.stops.includes('not_yet');
  const total = (side: 'before' | 'after') => {
    const value = r[side];
    return value === null ? '—' : amountText(r.unit, value);
  };
  const toMark = r.stops.includes('tagging')
    ? [...r.months.before, ...r.months.after].filter((k) => history.marked[k] !== 'all')
    : [];
  return (
    <details className="measured">
      <summary>
        <strong>{action.decision}</strong> <span>{impactLine(m, r)}</span>
      </summary>
      <p className="next">
        {CHANGE_LABELS[m.change]}, {day(m.startedOn)}, for{' '}
        {m.clients === 'all'
          ? 'the whole practice'
          : `${m.clients.length} client${m.clients.length === 1 ? '' : 's'}`}
        . {monthsText(r.months.before)} against {monthsText(r.months.after)}.
      </p>
      {early && <p className="next">There will be something to compare from {day(readyOn(m))}.</p>}
      {r.before !== null && (
        <table className="rtable">
          <thead>
            <tr>
              <th scope="col">A month, on average</th>
              <th scope="col" className="num">
                Before
              </th>
              <th scope="col" className="num">
                After
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{targetLabel(m.target)}</th>
              <td className="num">{total('before')}</td>
              <td className="num">{total('after')}</td>
            </tr>
            {r.rate && (
              <tr>
                <th scope="row">For every hundred</th>
                <td className="num">{minutes(r.rate.before)}</td>
                <td className="num">{minutes(r.rate.after)}</td>
              </tr>
            )}
            {r.parts.length > 1 &&
              r.parts.map((p) => (
                <tr key={p.activity} className="part">
                  <td>{activityLabel(p.activity)}</td>
                  <td className="num">{minutes(p.before)}</td>
                  <td className="num">{minutes(p.after)}</td>
                </tr>
              ))}
            {r.whole && !('job' in m.target && m.target.job === 'all') && (
              <tr>
                <td>All the time on these clients</td>
                <td className="num">{minutes(r.whole.before)}</td>
                <td className="num">{minutes(r.whole.after)}</td>
              </tr>
            )}
            {r.visits && r.unit !== 'visits_per_client' && (
              <tr>
                <td>Return visits for each client</td>
                <td className="num">{amountText('visits_per_client', r.visits.before)}</td>
                <td className="num">{amountText('visits_per_client', r.visits.after)}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
      {!usable && !early && (
        <p className="next">Mirror draws no conclusion from this, for the reasons below.</p>
      )}
      <ul>
        {usable && r.relative === null && (
          <li>There was none before, so there is no percentage.</li>
        )}
        {usable && relativeText(r) && r.verdict === 'unchanged' && (
          <li>
            The difference is {relativeText(r)}. Mirror calls it a change from 10%, and half an hour
            a month or half a visit.
          </li>
        )}
        {r.inScope > 0 && (
          <li>
            {r.clients} of {r.inScope} client{r.inScope === 1 ? '' : 's'} had work in every month,
            and only those are compared.
          </li>
        )}
        {r.unknown && (
          <li>
            Time with no known task: {percent(r.unknown.before)} before, {percent(r.unknown.after)}{' '}
            after.
          </li>
        )}
        {!early && r.stops.map((s) => <li key={s}>{STOP_TEXT[s]}</li>)}
        {r.caveats.map((c) => (
          <li key={c}>{CAVEAT_TEXT[c]}</li>
        ))}
        {of.kept && m.first && (
          <li>
            Some of these months are no longer kept, so this is the result from{' '}
            {DAY.format(m.first.at)}.
          </li>
        )}
        {of.first && (
          <li>
            On {DAY.format(of.first.at)} it was: {impactLine(m, of.first.result)} Worked out again
            now, it is different.
          </li>
        )}
        {usable && (
          <li>This is what was measured. It does not show that the change was the reason.</li>
        )}
      </ul>
      {toMark.map((k) => (
        <MarkedQuestion key={k} month={k} marked={history.marked[k] ?? null} onMarked={onMarked} />
      ))}
      {(r.stops.includes('workload') || r.caveats.includes('volume') || m.volume) && (
        <VolumeForm
          m={m}
          onSave={(volume) => change(({ volume: _, ...x }) => (volume ? { ...x, volume } : x))}
        />
      )}
      {isSoftware(m.change) && !early && <ByApplication db={db} m={m} zone={history.zone} />}
      <Elsewhere m={m} traits={traits} peer={peer} />
      {m.owner && <p className="next">{answerText(m.owner)}</p>}
      <p className="answers no-print">
        {usable && (
          <>
            <button type="button" className="link" onClick={() => answer('agreed')}>
              This looks right
            </button>
            <button type="button" className="link" onClick={() => answer('nothing_changed')}>
              Nothing really changed
            </button>
            <button
              type="button"
              className="link"
              onClick={() => answer({ later: Date.now() + LOOK_AGAIN_MS })}
            >
              Look again in a month
            </button>
            <button type="button" className="link" onClick={() => answer('dismissed')}>
              Dismiss
            </button>
          </>
        )}
        <button type="button" className="link" onClick={() => change(() => null)}>
          Stop measuring
        </button>
      </p>
    </details>
  );
}

/** Changes being measured, and the form for a new one when an action was chosen for it. */
export function Impact({
  db,
  measured,
  measuring,
  names,
  history,
  traits,
  peer,
  onDone,
  onChange,
  onMarked,
}: {
  db: () => Promise<MirrorDB>;
  measured: Measurement[];
  measuring: ReviewAction | null;
  names: { key: string; name: string }[];
  history: PracticeHistory;
  traits: Traits | null;
  peer: PeerData;
  onDone: () => void;
  onChange: () => Promise<void>;
  onMarked: (month: string, marked: Marked | null) => void;
}) {
  if (!measuring && measured.length === 0) return null;
  return (
    <section className="impact">
      <h2>What changed</h2>
      {measuring && (
        <MeasureForm
          key={measuring.id}
          db={db}
          action={measuring}
          names={names}
          history={history}
          onDone={async () => {
            onDone();
            await onChange();
          }}
        />
      )}
      {measured.map((m) => (
        <Result
          key={m.action.id}
          db={db}
          of={m}
          history={history}
          traits={traits}
          peer={peer}
          onChange={onChange}
          onMarked={onMarked}
        />
      ))}
      {measured.length > 0 && (
        <p className="note">Kept on this computer only, with the action each belongs to.</p>
      )}
    </section>
  );
}
