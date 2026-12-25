import {
  byTool,
  type Comparison,
  comparePeers,
  type Marked,
  METRICS,
  type Measured,
  type Metric,
  type MonthInput,
  metricOf,
  type SampleBand,
  SHARED_METRICS,
  type SharedMetric,
  type Traits,
} from '@mirror/core';
import { useState } from 'react';
import { pageUrl } from '../../lib/links.ts';
import {
  explain,
  METRIC_TITLES,
  MISSING_TEXT,
  measuredText,
  metricText,
  type PracticeHistory,
} from '../../lib/metrics.ts';
import { PROVIDER_LABELS } from '../../lib/summary.ts';
import { MIX_LABELS, SIZE_LABELS, VOLUME_LABELS } from '../../lib/taking-part-words.ts';
import type { PeerData } from './usePeerData.ts';

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const SHORT = new Intl.DateTimeFormat('en-GB', { month: 'short' });
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const mid = (month: string) => new Date(`${month}-15T12:00:00Z`);
export const monthName = (month: string) => MONTH.format(mid(month));
const shortName = (month: string) => SHORT.format(mid(month));

/** Mirror cannot tell time nobody marked from time there was none of, so it asks. */
export function MarkedQuestion({
  month,
  marked,
  onMarked,
}: {
  month: string;
  marked: Marked | null;
  onMarked: (month: string, marked: Marked | null) => void;
}) {
  return (
    <label className="marked no-print">
      <span>
        In {monthName(month)}, was time finding invoices, chasing documents and reviewing marked on
        the timesheets?
      </span>
      <select
        value={marked ?? ''}
        onChange={(e) => onMarked(month, (e.target.value || null) as Marked | null)}
      >
        <option value="">I’m not sure</option>
        <option value="all">All of it, or there was none</option>
        <option value="some">Some of it</option>
        <option value="none">No</option>
      </select>
    </label>
  );
}

/** The month to show: the one the review is on when it is over, or else the latest that is. */
const shownMonth = (history: PracticeHistory, month: string): MonthInput | undefined =>
  history.months.find((m) => m.month === month) ?? history.months.at(-1);

/** The practice beside itself: each figure for one month, and the same for the months before. */
export function OwnHistory({
  history,
  month,
  onMarked,
}: {
  history: PracticeHistory;
  month: string;
  onMarked: (month: string, marked: Marked | null) => void;
}) {
  const now = shownMonth(history, month);
  if (!now)
    return (
      <section>
        <h2>Compared with your own history</h2>
        <p className="note">This starts with your first whole month, once it is over.</p>
      </section>
    );
  const earlier = history.months.filter((m) => m.month < now.month);
  const rows = Object.values(METRICS).map((metric) => ({ metric, r: metric.measure(now) }));
  const known = rows.filter(({ r }) => r.ok || r.atLeast !== undefined);
  const unknown = rows.filter(({ r }) => !r.ok && r.atLeast === undefined);
  return (
    <section>
      <h2>Compared with your own history</h2>
      <MarkedQuestion month={now.month} marked={now.marked} onMarked={onMarked} />
      {known.length > 0 && (
        <table className="rtable review-table">
          <thead>
            <tr>
              <th scope="col">Figure</th>
              <th scope="col" className="num">
                {monthName(now.month)}
              </th>
            </tr>
          </thead>
          {known.map(({ metric, r }) => (
            <tbody className="job" key={metric.id}>
              <tr>
                <th scope="row">{METRIC_TITLES[metric.id]}</th>
                <td className="num">{measuredText(metric, r)}</td>
              </tr>
              <tr className="job-more">
                <td colSpan={2}>
                  {earlier.length > 0 && (
                    <p className="next">
                      Before:{' '}
                      {earlier
                        .map((m) => {
                          const text = measuredText(metric, metric.measure(m));
                          return `${shortName(m.month)} ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
                        })
                        .join(', ')}
                      .
                    </p>
                  )}
                  <details>
                    <summary>How was this calculated?</summary>
                    <ul>
                      <li>{monthName(now.month)}, the whole practice.</li>
                      {explain(metric, now).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </details>
                </td>
              </tr>
            </tbody>
          ))}
        </table>
      )}
      {unknown.length > 0 && (
        <details className="more">
          <summary>Not known for {monthName(now.month)}</summary>
          <ul>
            {unknown.map(({ metric, r }) => (
              <li key={metric.id}>
                {METRIC_TITLES[metric.id]}: {r.ok ? '' : MISSING_TEXT[r.why]}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** "20 to 49" or "100 or more": how many practices is only ever given roughly. */
export const sampleText = (band: SampleBand) =>
  band === '100+' ? '100 or more' : band.replace('-', ' to ');

/** "Bookkeeping, 2 to 5 people". */
function groupText(path: readonly string[]): string {
  const [mix, second, tool] = path;
  const first = mix === 'both' ? 'Bookkeeping, accounts and tax' : MIX_LABELS[mix as Traits['mix']];
  const size = SIZE_LABELS[second as Traits['size']];
  const volume = VOLUME_LABELS[second as NonNullable<Traits['volume']>];
  return [
    first,
    ...(size ? [second === '1' ? 'one person' : `${size} people`] : []),
    ...(volume ? [`${volume.toLowerCase()} bills a month`] : []),
    ...(tool ? [toolText(tool)] : []),
  ].join(', ');
}
const toolText = (tool: string) =>
  tool === 'none'
    ? 'no application for reading bills'
    : tool === 'several'
      ? 'more than one application for reading bills'
      : (PROVIDER_LABELS[tool] ?? tool);

/** "5 points above, 50% higher". */
export function gapText(metric: Metric, c: Extract<Comparison, { state: 'compared' }>): string {
  if (c.side === 'level') return 'About the same as the middle practice.';
  const size = Math.abs(c.gap);
  const amount =
    metric.unit === 'percent'
      ? `${Number(size.toFixed(1))} point${size === 1 ? '' : 's'}`
      : metricText(metric.unit, size);
  const relative =
    c.relative === null
      ? ''
      : `, ${Math.round(Math.abs(c.relative))}% ${c.relative > 0 ? 'higher' : 'lower'}`;
  return `${amount} ${c.side} the middle practice${relative}.`;
}

function PeerRow({ metric, c, asked }: { metric: Metric; c: Comparison; asked: string }) {
  if (c.state === 'none' || c.state === 'no_traits') return null;
  const { group } = c;
  const middle = c.state === 'compared' ? c.middle : null;
  return (
    <tbody className="job">
      <tr>
        <th scope="row">{METRIC_TITLES[metric.id]}</th>
        <td className="num">{c.state === 'compared' ? metricText(metric.unit, c.own) : '—'}</td>
        <td className="num">{metricText(metric.unit, c.median)}</td>
      </tr>
      <tr className="job-more">
        <td colSpan={3}>
          <p className="next">
            {c.state === 'compared'
              ? gapText(metric, c)
              : `Your own figure for ${monthName(group.period)} is not known. ${MISSING_TEXT[c.why]}`}
            {middle &&
              ` Half of these practices are between ${metricText(metric.unit, middle.low)} and ${metricText(metric.unit, middle.high)}; you are ${middle.place === 'within' ? 'among them' : `${middle.place} that`}.`}
          </p>
          <details>
            <summary>How was this calculated?</summary>
            <ul>
              <li>
                {monthName(group.period)}, on both sides.
                {group.period !== asked &&
                  ` ${monthName(asked)} has no summary, so this is the newest month that has one.`}
              </li>
              <li>
                The group: {groupText(group.path)}. {sampleText(group.practices)} practices.
                {group.broadened &&
                  ' Too few were closer to yours, so this is a wider group than your own.'}
              </li>
              <li>
                The middle practice is the median: half are above it and half below. The summary was
                made on {DAY.format(new Date(`${group.built}T12:00:00Z`))}, and yours may be one of
                the practices in it.
              </li>
              <li>
                These are practices that use Mirror and chose to take part. They do not stand for
                every practice in the country.
              </li>
              <li>A difference does not say why.</li>
              <li>
                Your own figure was set beside theirs on this computer. Looking at this sends
                nothing.
              </li>
            </ul>
          </details>
        </td>
      </tr>
    </tbody>
  );
}

/** Reads the newest summaries, when somebody presses it and at no other time. */
function ReadSummaries({ peer }: { peer: PeerData }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const { read } = peer;
  if (!read) return null;
  return (
    <p className="note no-print">
      <button
        type="button"
        className="button quiet-button"
        disabled={state === 'busy'}
        onClick={async () => {
          setState('busy');
          setState((await read()) ? 'idle' : 'failed');
        }}
      >
        {state === 'busy'
          ? 'Reading…'
          : peer.fetchedAt === null
            ? 'Compare with similar practices'
            : 'Read the newest summaries'}
      </button>{' '}
      <span role="status">
        {state === 'failed'
          ? 'The summaries could not be read. Try again later.'
          : peer.fetchedAt === null
            ? 'This reads one file from Reveal, the same for everyone. Nothing about your practice is sent.'
            : `Last read on ${DAY.format(peer.fetchedAt)}.`}
      </span>
    </p>
  );
}

/** The practice beside others like it, from summaries that are the same for everyone. */
export function SimilarPractices({
  history,
  month,
  traits,
  peer,
}: {
  history: PracticeHistory;
  month: string;
  traits: Traits | null;
  peer: PeerData;
}) {
  const asked = shownMonth(history, month)?.month ?? month;
  const own =
    (metric: Metric) =>
    (m: string): Measured | null => {
      const input = history.months.find((x) => x.month === m);
      return input ? metric.measure(input) : null;
    };
  const rows = (Object.keys(SHARED_METRICS) as SharedMetric[]).map((shared) => {
    const metric = metricOf(shared);
    return { metric, c: comparePeers(shared, asked, own(metric), traits, peer.releases) };
  });
  const found = rows.filter(({ c }) => c.state === 'compared' || c.state === 'no_own');
  const tools = peer.on ? byTool(asked, traits, peer.releases) : null;
  return (
    <section>
      <h2>Compare with similar practices</h2>
      {!peer.on ? (
        <p className="note">
          Comparing with other practices is not switched on, so there is nothing to show here.
        </p>
      ) : !traits ? (
        <p className="note">
          First say what kind of practice this is, in{' '}
          <a href={pageUrl('settings')} target="_blank" rel="noreferrer">
            Settings
          </a>
          , so that it is only set beside ones like it.
        </p>
      ) : peer.fetchedAt === null ? null : found.length === 0 ? (
        <p className="note">Not enough comparable practices yet.</p>
      ) : (
        <>
          <table className="rtable review-table">
            <thead>
              <tr>
                <th scope="col">Figure</th>
                <th scope="col" className="num">
                  You
                </th>
                <th scope="col" className="num">
                  Middle practice
                </th>
              </tr>
            </thead>
            {found.map(({ metric, c }) => (
              <PeerRow key={metric.id} metric={metric} c={c} asked={asked} />
            ))}
          </table>
          {found.length < rows.length && (
            <p className="note">Not enough comparable practices yet for the other figures.</p>
          )}
        </>
      )}
      {peer.on && traits && <ReadSummaries peer={peer} />}
      {tools && (
        <details className="more">
          <summary>Time on bills and receipts, by the application that reads them</summary>
          <ul>
            {tools.tools.map(({ tool, cell }) => (
              <li key={tool}>
                {toolText(tool)}: {metricText('minutes', cell.median)} a month for each client in
                the middle practice, from {sampleText(cell.practices)} practices.
              </li>
            ))}
          </ul>
          <p>
            {monthName(tools.period)}. The practices differ in other ways too, so this does not show
            that one application is better than another.
          </p>
        </details>
      )}
    </section>
  );
}
