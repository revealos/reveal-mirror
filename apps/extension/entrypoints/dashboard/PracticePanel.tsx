import { clientMs, type PracticeMonth, type WorkLine } from '@mirror/core';
import { useEffect, useState } from 'react';
import { activityLabel } from '../../lib/activities.ts';
import { clientLinks, clientRef, feesByClient, type MirrorDB } from '../../lib/db.ts';
import { clientEconomics, percent } from '../../lib/economics.ts';
import { shownAs } from '../../lib/linked.ts';
import { pageUrl } from '../../lib/links.ts';
import { membership, practiceKeys, practiceView } from '../../lib/practice.ts';
import { feeShare, pounds, type Report } from '../../lib/report.ts';
import { minutes } from '../../lib/summary.ts';

interface Row {
  key: string;
  name: string;
  ms: number;
  top: string;
  feeUsedPence: number | null;
  labourPence: number | null;
  feeLessLabourPence: number | null;
  margin: number | null;
}

const signed = (pence: number) => (pence < 0 ? `−${pounds(-pence)}` : pounds(pence));

/** The owner's view of the practice's month: everyone's time, added up, with no one's own figure. */
export function PracticePanel({ report, db }: { report: Report; db: () => Promise<MirrorDB> }) {
  const [state, setState] = useState<{ month: PracticeMonth; rows: Row[] } | null>(null);

  useEffect(() => {
    (async () => {
      const d = await db();
      const member = await membership(d);
      const month = member?.role === 'owner' ? (await practiceView(d))[report.monthKey] : undefined;
      if (!month) {
        setState(null);
        return;
      }
      const byPractice = new Map(
        [...(await practiceKeys(d))].map(([own, shared]) => [shared, own]),
      );
      const clients = new Map((await d.getAll('clients')).map((c) => [c.orgKey, c]));
      const links = await clientLinks(d);
      const fees = await feesByClient(d, report.monthKey);
      const share = feeShare(report);
      let unnamed = 0;
      // Entries linked as one client are added up, under the one they are shown as.
      const totals = new Map<string, { key: string; byActivity: Record<string, number> }>();
      for (const [key, byActivity] of Object.entries(month.clients)) {
        const mine = byPractice.get(key);
        const shown = mine ? shownAs(links, mine) : key;
        const seen = totals.get(shown);
        if (!seen) totals.set(shown, { key, byActivity: { ...byActivity } });
        else
          for (const [name, ms] of Object.entries(byActivity))
            seen.byActivity[name] = (seen.byActivity[name] ?? 0) + ms;
      }
      const rows = [...totals]
        .map(([shown, { key, byActivity }]): Row => {
          const own = shown === key ? undefined : shown;
          const record = own ? clients.get(own) : undefined;
          const label = record?.label ?? month.labels[key];
          const name = record
            ? `${clientRef(record.ref)}${label ? ` · ${label}` : ''}`
            : (label ?? `Not opened here ${++unnamed}`);
          const fee = own ? fees.get(own) : undefined;
          const lines = Object.entries(byActivity).map(
            ([activity, ms]) =>
              ({
                day: 0,
                orgKey: key,
                workflow: 'other',
                activity,
                source: 'recorded',
                ms,
              }) as WorkLine,
          );
          // The practice total covers every Mirror in the practice, so the margin can show.
          const e = clientEconomics(
            lines,
            fee === undefined ? null : fee * share,
            report.labourPence,
            true,
          );
          return {
            key,
            name,
            ms: clientMs(byActivity),
            top: e.activities[0] ? activityLabel(e.activities[0].activity) : '—',
            feeUsedPence: e.feePence,
            labourPence: e.labourPence,
            feeLessLabourPence: e.feeLessLabourPence,
            margin: e.margin,
          };
        })
        .sort((a, b) => b.ms - a.ms);
      setState({ month, rows });
    })();
  }, [db, report]);

  if (!state) return null;
  const { month, rows } = state;
  const total = rows.reduce((s, r) => s + r.ms, 0);
  const mirrors = `${month.contributors} Mirror${month.contributors === 1 ? '' : 's'}`;
  return (
    <section className="card panel cost-panel practice-panel">
      <div className="panel-head">
        <h2>Practice this month</h2>
        <span className="meta">
          {minutes(total)} from {mirrors}, added up
        </span>
      </div>
      <p className="practice-review-link">
        <a href={`${pageUrl('review')}?month=${report.monthKey}`} target="_blank" rel="noreferrer">
          Open the practice review
        </a>{' '}
        for clients over budget, returned to often, or with reasons given, and the actions you
        decide on.
      </p>
      {rows.length === 0 ? (
        <p className="empty">No client time added yet. Each Mirror adds once a day.</p>
      ) : (
        <table className="table cost-table">
          <thead>
            <tr>
              <th scope="col">Client</th>
              <th scope="col">Most time on</th>
              <th scope="col" className="num">
                Hours
              </th>
              <th scope="col" className="num">
                Fee used
              </th>
              <th scope="col" className="num">
                Labour
              </th>
              <th scope="col" className="num">
                Contribution
              </th>
              <th scope="col" className="num">
                Margin
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const negative = (r.feeLessLabourPence ?? 0) < 0;
              return (
                <tr key={r.key}>
                  <th scope="row">{r.name}</th>
                  <td>{r.top}</td>
                  <td className="num">{minutes(r.ms)}</td>
                  <td className="num">{r.feeUsedPence === null ? '—' : pounds(r.feeUsedPence)}</td>
                  <td className="num">{r.labourPence === null ? '—' : pounds(r.labourPence)}</td>
                  <td className={`num${negative ? ' negative' : ''}`}>
                    {r.feeLessLabourPence === null ? '—' : signed(r.feeLessLabourPence)}
                  </td>
                  <td className={`num${negative ? ' negative' : ''}`}>
                    {r.margin === null ? (
                      <span className="unavailable">
                        {r.feeUsedPence === null
                          ? 'Needs a fee'
                          : report.labourPence === null
                            ? 'Needs a staff cost'
                            : 'No fee'}
                      </span>
                    ) : (
                      percent(r.margin)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="table-note">
        Every Mirror in the practice adds its client time once a day, so this can be up to a day
        behind. It holds the sum only. In a practice of two, taking away your own time leaves the
        other person’s, and the tasks it went on. If only one person has added to a month, the total
        is theirs. For a client only one other person works on, it leaves that person’s time. Fees
        are the ones set on this computer.
      </p>
    </section>
  );
}
