import '../../lib/fonts.css';
import '../../lib/theme.css';
import './report.css';
import { zoneFormat, zoneParts } from '@mirror/core';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { openMirrorDB } from '../../lib/db.ts';
import { percent } from '../../lib/economics.ts';
import { missing, serviceText, valueFor } from '../../lib/explore.ts';
import { Lockup, Mark } from '../../lib/Mark.tsx';
import { loadProfit, type ProfitMonth, rowsIn } from '../../lib/profit.ts';
import {
  buildReport,
  pounds,
  type Report,
  type SummaryRow,
  summaryRows,
} from '../../lib/report.ts';
import { formatDuration, WORKFLOW_LABELS } from '../../lib/summary.ts';

const GENERATED = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/**
 * A moment inside the month from `?month=2026-12`, or now. Mid-month, so the month is the same in
 * any time zone; the report works out where it starts.
 */
function requestedMonth(): number {
  const m = /^(\d{4})-(\d{2})$/.exec(new URLSearchParams(location.search).get('month') ?? '');
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, 15, 12) : Date.now();
}

const task = (workflow: string) => WORKFLOW_LABELS[workflow] ?? workflow;

/** Two or three plain sentences on what stands out this month. */
function lede(report: Report): string {
  const parts: string[] = [];
  const top = report.byWorkflow[0];
  if (top)
    parts.push(`${task(top.workflow)} took ${formatDuration(top.ms)}, more than any other task.`);
  const rated = report.clients.filter((c) => c.perHourPence !== null);
  if (rated.length === 0) {
    parts.push('Add monthly fees in the dashboard to see what each client earns per hour.');
    return parts.join(' ');
  }
  const { below, of } = report.below;
  parts.push(
    `${
      of === 1
        ? `The one client with a fee was ${below === 1 ? '' : 'not '}under`
        : `${below === 0 ? 'None' : below} of the ${of} clients with fees ${below === 1 ? 'was' : 'were'} under`
    } the ${pounds(report.targetPence)} target.`,
  );
  const lowest = rated[0];
  const highest = rated[rated.length - 1];
  if (rated.length >= 2 && lowest?.perHourPence && highest?.perHourPence && report.medianPence) {
    const half = lowest.perHourPence < report.medianPence / 2;
    parts.push(
      `${lowest.name} earned ${pounds(lowest.perHourPence)} an hour, ${half ? 'less than half' : 'against'} the practice median of ${pounds(report.medianPence)}; ${highest.name} earned ${pounds(highest.perHourPence)}.`,
    );
  }
  return parts.join(' ');
}

function Sheet({
  report,
  profit,
  withNames,
}: {
  report: Report;
  profit: ProfitMonth | null;
  withNames: boolean;
}) {
  // Worth a table once some of the time has a service.
  const services = profit ? rowsIn(profit, 'service', {}) : [];
  const byService = services.some((s) => s.key !== null) ? services : [];
  /** Any fee given to a service. Without one, those columns would be all dashes. */
  const divided = byService.some((s) => s.key !== null && s.figures.feePence !== null);
  const { rows, others, total } = summaryRows(report, 8, withNames);
  const rangeLabel = `1–${zoneParts(report.to - 1, report.zone).day} ${zoneFormat(report.zone, { month: 'long' }).format(report.from)}`;
  const rate = (p: number | null, low = false) => (
    <td className={`num${low ? ' low' : ''}`}>{p === null ? '—' : pounds(p)}</td>
  );
  const fee = (p: number | null) => <td className="num">{p === null ? 'No fee' : pounds(p)}</td>;
  const costed = report.labourPence !== null;
  const money = (p: number | null) => (p === null ? '—' : p < 0 ? `−${pounds(-p)}` : pounds(p));
  const costs = (r: SummaryRow) =>
    costed && (
      <>
        <td className="num">{money(r.labourPence)}</td>
        <td className="num">{money(r.feeLessLabourPence)}</td>
        <td className="num">{r.margin === null ? '—' : percent(r.margin)}</td>
      </>
    );

  return (
    <article className="sheet">
      <header className="report-head">
        <div>
          <span className="label">Monthly report · {report.range}</span>
          <h1>Time and earnings by client, {report.title}</h1>
        </div>
        <Lockup size="large" byline />
      </header>

      <dl className="stats">
        <div>
          <dt>Active time</dt>
          <dd>{formatDuration(report.activeMs)}</dd>
        </div>
        <div>
          <dt>Placed</dt>
          <dd>{formatDuration(report.placedMs)}</dd>
        </div>
        <div>
          <dt>Median / hour</dt>
          <dd>{report.medianPence === null ? '—' : pounds(report.medianPence)}</dd>
        </div>
        <div>
          <dt>Clients</dt>
          <dd>{report.clients.length}</dd>
        </div>
      </dl>

      {report.activeMs > 0 ? (
        <p className="lede">{lede(report)}</p>
      ) : (
        <p className="lede">Nothing was measured in {report.title}.</p>
      )}

      {rows.length > 0 && (
        <>
          <h2>Clients</h2>
          <table className="rtable">
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Software</th>
                <th scope="col" className="num">
                  Time
                </th>
                <th scope="col" className="num">
                  Monthly fee
                </th>
                <th scope="col" className="num">
                  Per hour
                </th>
                {costed && (
                  <>
                    <th scope="col" className="num">
                      Labour
                    </th>
                    <th scope="col" className="num">
                      Contribution
                    </th>
                    <th scope="col" className="num">
                      Margin
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  <td className="software">{r.software}</td>
                  <td className="num">{formatDuration(r.ms)}</td>
                  {fee(r.feePence)}
                  {rate(
                    r.perHourPence,
                    r.perHourPence !== null && r.perHourPence < report.targetPence,
                  )}
                  {costs(r)}
                </tr>
              ))}
              {others && (
                <tr>
                  <th scope="row">{others.label}</th>
                  <td className="software">{others.software}</td>
                  <td className="num">{formatDuration(others.ms)}</td>
                  {fee(others.feePence)}
                  {rate(others.perHourPence)}
                  {costs(others)}
                </tr>
              )}
              <tr className="total">
                <th scope="row">{total.label}</th>
                <td />
                <td className="num">{formatDuration(total.ms)}</td>
                {fee(total.feePence)}
                {rate(total.perHourPence)}
                {costs(total)}
              </tr>
            </tbody>
          </table>
          <p className="note">
            Effective hourly = monthly fee ÷ measured time, for clients with a fee and at least 15
            minutes.
            {costed
              ? ` Labour is time × ${pounds(report.labourPence ?? 0)} an hour of staff time, the practice’s own estimate. Contribution is the fee less labour, before overheads. It and margin are shown for clients the practice said one person works on, and in a combined row when every client in it has them.`
              : ' Staff cost is not included.'}
            {report.current &&
              ` The month is still running, so ${report.feeDays} of ${report.monthDays} days of each fee are counted.`}{' '}
            Figures under the {pounds(report.targetPence)} target are in bold.
          </p>
        </>
      )}

      {profit && byService.length > 0 && (
        <>
          <h2>Services</h2>
          <table className="rtable">
            <thead>
              <tr>
                <th scope="col">Service</th>
                {[
                  'Time',
                  ...(divided ? ['Fees'] : []),
                  ...(costed ? ['Labour'] : []),
                  ...(costed && divided ? ['Contribution', 'Margin'] : []),
                ].map((h) => (
                  <th key={h} scope="col" className="num">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {byService.map(({ key, figures: f }) => (
                <tr key={key ?? 'none'}>
                  <th scope="row">{serviceText(profit, key)}</th>
                  <td className="num">{formatDuration(f.ms)}</td>
                  {divided && <td className="num">{money(f.feePence)}</td>}
                  {costed && <td className="num">{money(f.labourPence)}</td>}
                  {costed && divided && (
                    <>
                      <td className="num">{money(valueFor(f, 'contribution'))}</td>
                      <td className="num">{f.margin === null ? '—' : percent(f.margin)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">
            {divided
              ? 'Fees count towards a service only where the practice said how they divide; they are never divided by time.'
              : 'The practice has not said how its fees divide between services, so what each one makes is not shown.'}
            {divided &&
              byService.some((s) => missing(s.figures, 'contribution', { service: s.key })) &&
              ' A dash means something needed for that figure is not known.'}
          </p>
        </>
      )}

      {report.byWorkflow.length > 0 && (
        <>
          <h2>Time by task</h2>
          <table className="rtable">
            <thead>
              <tr>
                <th scope="col">Task</th>
                <th scope="col" className="num">
                  Time
                </th>
              </tr>
            </thead>
            <tbody>
              {report.byWorkflow.map((t) => (
                <tr key={t.workflow}>
                  <th scope="row">{task(t.workflow)}</th>
                  <td className="num">{formatDuration(t.ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <section className="method">
        <h2>How this was measured</h2>
        <p>
          Time counts while the open tab in the browser is on an application allowed in Mirror,
          including while the person works in another app beside it. It stops after 10 minutes
          without keyboard or mouse use, or when the screen is locked. Background tabs never count.
        </p>
        <p>
          Clients are identified from the software’s own web address or, where that is missing, a
          single identifier on the page.{' '}
          {report.toCheckMs > 0
            ? `${formatDuration(report.toCheckMs)} could not be placed and is excluded from the client figures above.`
            : 'All measured time was placed with a client.'}
          {report.confirmedMs > 0 &&
            ` ${formatDuration(report.confirmedMs)} was assigned to clients by hand.`}
          {report.filling.ms > 0 &&
            ` ${formatDuration(report.filling.ms)} was filled in by Mirror from earlier answers.`}
          {report.manualMs > 0 &&
            ` ${formatDuration(report.manualMs)} of work away from the browser was entered by hand and is included.`}
        </p>
        <p>
          Measured on {report.daysRecorded} of {report.workingDays} working days, {rangeLabel}.{' '}
          {withNames
            ? 'This copy includes the names you gave clients.'
            : 'Clients are shown as references; names you added are left out of this report.'}{' '}
          Produced on this computer.
        </p>
      </section>

      <footer className="report-foot">
        <span className="foot-maker">
          <span className="foot-mark">
            <Mark width={11} />
          </span>
          Mirror by Reveal
        </span>
        <span>Measured on this computer. Free for any practice at revealos.com/mirror</span>
        <span>Generated {GENERATED.format(Date.now())}</span>
      </footer>
    </article>
  );
}

function ReportPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [profit, setProfit] = useState<ProfitMonth | null>(null);
  const [withNames, setWithNames] = useState(false);

  useEffect(() => {
    (async () => {
      const db = await openMirrorDB();
      const r = await buildReport(db, requestedMonth(), Date.now());
      setProfit(await loadProfit(db, r.from, r.to));
      db.close();
      setReport(r);
      document.title = `Mirror report, ${r.title}`;
    })();
  }, []);

  if (!report) return null;
  return (
    <>
      <div className="toolbar">
        <label>
          <input
            type="checkbox"
            checked={withNames}
            onChange={(e) => setWithNames(e.target.checked)}
          />
          Include the names I gave clients
        </label>
        <button type="button" className="button" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </div>
      <Sheet report={report} profit={profit} withNames={withNames} />
    </>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <ReportPage />
    </StrictMode>,
  );
}
