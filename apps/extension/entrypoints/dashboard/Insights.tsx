import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { stepFor } from '../../lib/advice.ts';
import { type Months, noMonth } from '../../lib/ask.ts';
import type { MirrorDB } from '../../lib/db.ts';
import { type ExploreState, type Measure, phraseFor, show, valueFor } from '../../lib/explore.ts';
import { followUp } from '../../lib/impact.ts';
import {
  documentCells,
  type Insight,
  insightsIn,
  MAX_INSIGHTS,
  type PutAway,
  put,
  savePutAway,
  toShow,
  whatIfText,
} from '../../lib/insights.ts';
import { pageUrl } from '../../lib/links.ts';
import { figuresIn } from '../../lib/profit.ts';
import type { Opening } from './useProfit.ts';

function compareText(months: Months, i: Insight): string {
  const { where, measure } = i.slice;
  const before = months.before;
  if (!before || before.profit.cells.length === 0) return noMonth(months.now, 'before');
  if (i.kind === 'documents') {
    const [a, b] = [months.now, before].map((m) =>
      documentCells(m).reduce((s, c) => s + c.ms, 0),
    ) as [number, number];
    const then = before.partial ? before.range : before.title;
    return a === b
      ? `Getting documents took ${show(a, 'hours')} in both.`
      : `Getting documents went from ${show(b, 'hours')} in ${then} to ${show(a, 'hours')}.`;
  }
  const f = figuresIn(months.now, where);
  const g = figuresIn(before, where);
  if (!f || !g) return 'These months can’t be compared here.';
  const past = before.partial ? before.range : before.title;
  const went = (name: string, m: Measure) =>
    valueFor(f, m) === valueFor(g, m)
      ? `${name} stayed at ${show(valueFor(f, m), m)}.`
      : `${name} went from ${show(valueFor(g, m), m)} in ${past} to ${show(valueFor(f, m), m)}.`;
  const about = phraseFor(months.now, where);
  const hours = `${about ? `${about}: h` : 'H'}${went('Hours', 'hours').slice(1)}`;
  if (valueFor(f, 'contribution') !== null && valueFor(g, 'contribution') !== null)
    return `${hours} ${went('Contribution', 'contribution')}`;
  return measure === 'hours' ? hours : `${hours} Contribution is not known for both months.`;
}

function Card({
  insight,
  months,
  onShow,
  onPut,
}: {
  insight: Insight;
  months: Months;
  onShow: (slice: ExploreState) => void;
  onPut: (forGood: boolean) => void;
}) {
  const [shown, setShown] = useState<'compare' | 'what-if' | null>(null);
  const typical = insight.kind === 'loss' || insight.kind === 'over-fee';
  const step = stepFor(months.now, insight, false);
  return (
    <article className="card insight">
      <h3>{insight.title}</h3>
      <p>{insight.facts.join(' ')}</p>
      {insight.question && <p className="insight-question">{insight.question}</p>}
      {step && <p>Worth doing: {step}</p>}
      <div className="insight-actions">
        {insight.kind === 'measured' ? (
          <a href={pageUrl('review')}>Look at it in the practice review</a>
        ) : (
          <>
            <button type="button" className="link" onClick={() => onShow(insight.slice)}>
              Show the breakdown
            </button>
            <button
              type="button"
              className="link"
              aria-expanded={shown === 'compare'}
              onClick={() => setShown(shown === 'compare' ? null : 'compare')}
            >
              Compare months
            </button>
          </>
        )}
        {insight.whatIf && (
          <button
            type="button"
            className="link"
            aria-expanded={shown === 'what-if'}
            onClick={() => setShown(shown === 'what-if' ? null : 'what-if')}
          >
            What if {insight.whatIf.label.split(' ')[0]} took half as long?
          </button>
        )}
      </div>
      {shown && (
        <div className="insight-more" role="status">
          {(shown === 'compare'
            ? [compareText(months, insight)]
            : whatIfText(months.now, insight)
          ).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      <div className="insight-foot">
        <button type="button" className="link" onClick={() => onPut(true)}>
          {typical ? 'Yes, that’s usual' : 'Dismiss'}
        </button>
        <button type="button" className="link" onClick={() => onPut(false)}>
          {insight.question ? 'Not sure, ask me next week' : 'Remind me next week'}
        </button>
      </div>
    </article>
  );
}

/**
 * What is worth attention, worked out again whenever the figures change. A finding whose reason
 * has been put right goes by itself; one put away stays away unless it grows.
 */
export function Insights({
  months,
  opened,
  db,
  onShow,
  fallback,
}: {
  months: Months;
  /** What had been put away when the page opened, and the measured change to show first. */
  opened: Opening;
  db: () => Promise<MirrorDB>;
  onShow: (slice: ExploreState) => void;
  fallback: ReactNode;
}) {
  const [away, setAway] = useState(opened.away);
  const [undo, setUndo] = useState<PutAway | null>(null);
  const [measured, setMeasured] = useState(opened.measured);
  // A measured change that is ready comes first: the owner asked to be told. The one the page opened
  // with is there from the start, and this finds the next once it is put away.
  useEffect(() => {
    let live = true;
    db()
      .then((d) => followUp(d, away, Date.now()))
      .then((ready) => live && setMeasured(ready))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [db, away]);
  const all = useMemo(() => insightsIn(months.now, months.before), [months]);
  const list = [...(measured ? [measured] : []), ...toShow(all, away, Date.now())].slice(
    0,
    MAX_INSIGHTS,
  );
  const change = async (next: PutAway, before: PutAway | null) => {
    setAway(next);
    setUndo(before);
    await savePutAway(await db(), next);
  };
  return (
    <>
      {list.length > 0 ? (
        <section className="insights" aria-label="Worth a look">
          {list.map((i) => (
            <Card
              key={i.id}
              insight={i}
              months={months}
              onShow={onShow}
              onPut={(forGood) => change(put(away, i, Date.now(), forGood), away)}
            />
          ))}
        </section>
      ) : (
        fallback
      )}
      {undo && (
        <p className="quiet-line" role="status">
          Put away. Mirror brings it back if it grows by a quarter or more.{' '}
          <button type="button" className="link" onClick={() => change(undo, null)}>
            Undo
          </button>
        </p>
      )}
    </>
  );
}
