import { Fragment, type KeyboardEvent, useState } from 'react';
import { activityLabel, SOURCE_LABELS } from '../../lib/activities.ts';
import { percent } from '../../lib/economics.ts';
import { type ClientRow, pounds, type Report } from '../../lib/report.ts';
import { selectAll } from '../../lib/select-all.ts';
import { minutes } from '../../lib/summary.ts';

/** "£100" or "−£50". */
function signed(pence: number): string {
  return pence < 0 ? `−${pounds(-pence)}` : pounds(pence);
}

/** Why a client's margin cannot be shown yet, or null when it can. */
export function marginGap(row: ClientRow, report: Report): string | null {
  if (row.feeUsedPence === null) return 'Needs a fee';
  if (report.labourPence === null) return 'Needs a staff cost';
  if (!row.sole) return 'This device only';
  if (row.feeUsedPence === 0) return 'No fee';
  return null;
}

function LabourSetting({
  report,
  onLabour,
}: {
  report: Report;
  onLabour: (text: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const commit = async () => {
    if (await onLabour(draft)) setEditing(false);
  };
  if (editing) {
    return (
      <label className="end labour-edit">
        An hour of staff time costs £{' '}
        <input
          // biome-ignore lint/a11y/noAutofocus: opened by the user's own click
          autoFocus
          onFocus={selectAll}
          inputMode="decimal"
          aria-label="Staff cost per hour in pounds"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEditing(false);
          }}
          onBlur={commit}
        />
      </label>
    );
  }
  const start = () => {
    setDraft(report.labourPence === null ? '' : String(report.labourPence / 100));
    setEditing(true);
  };
  return report.labourPence === null ? (
    <button type="button" className="link end" onClick={start}>
      Add what an hour of staff time costs
    </button>
  ) : (
    <span className="end labour-line">
      Staff time at {pounds(report.labourPence)} an hour ·{' '}
      <button type="button" className="link" onClick={start}>
        change
      </button>
    </span>
  );
}

function Detail({
  row,
  report,
  month,
  onSole,
}: {
  row: ClientRow;
  report: Report;
  month: string;
  onSole: (sole: boolean) => Promise<void>;
}) {
  const e = row.economics;
  const sources = [
    [SOURCE_LABELS.recorded, e.measuredMs],
    [SOURCE_LABELS.allocated, e.splitMs],
    [SOURCE_LABELS.manual, e.enteredMs],
  ].filter(([, ms]) => (ms as number) > 0);
  return (
    <div className="cost-detail">
      {e.finding && <p className="cost-finding">{e.finding}</p>}
      <table className="table activity-table">
        <thead>
          <tr>
            <th scope="col">Activity</th>
            <th scope="col" className="num">
              Time
            </th>
            <th scope="col" className="num">
              Share
            </th>
            <th scope="col" className="num">
              Labour
            </th>
          </tr>
        </thead>
        <tbody>
          {e.activities.map((a) => (
            <tr key={a.activity}>
              <th scope="row">{activityLabel(a.activity)}</th>
              <td className="num">{minutes(a.ms)}</td>
              <td className="num">{percent(a.share)}</td>
              <td className="num">{a.labourPence === null ? '—' : pounds(a.labourPence)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cost-sources">
        {sources.map(([label, ms]) => `${label} ${minutes(ms as number)}`).join(' · ')}
      </p>
      {row.feePence !== null && row.feeUsedPence !== row.feePence && (
        <p className="cost-sources">
          {pounds(row.feeUsedPence ?? 0)} of the {pounds(row.feePence)} monthly fee counts, for{' '}
          {report.feeDays} of {report.monthDays} days.
        </p>
      )}
      <label className="sole">
        <input type="checkbox" checked={row.sole} onChange={(ev) => onSole(ev.target.checked)} />
        Only I work on this client in {month}
      </label>
      <p className="cost-sources">
        {row.sole
          ? 'Mirror takes this time as all the work on the client this month, so it shows the margin.'
          : 'Until then the figures cover time recorded on this device, which may not be all the work, so no margin is shown.'}{' '}
        Margin is the fee less labour, before overheads.
      </p>
    </div>
  );
}

/** Each client's month: hours, what they cost and what the fee left. */
export function Costs({
  report,
  onLabour,
  onSole,
}: {
  report: Report;
  onLabour: (text: string) => Promise<boolean>;
  onSole: (orgKey: string, sole: boolean) => Promise<void>;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const rows = [...report.clients].sort((a, b) => b.ms - a.ms);
  const month = report.title.split(' ')[0] ?? report.title;
  if (rows.length === 0) return null;
  return (
    <section className="card panel cost-panel">
      <div className="panel-head">
        <h2>Cost by client</h2>
        <span className="meta">open a client to see what took the time</span>
        <LabourSetting report={report} onLabour={onLabour} />
      </div>
      <div className="cost-scroll">
        <table className="table cost-table">
          <thead>
            <tr>
              <th scope="col">Client</th>
              <th scope="col" className="num">
                Fee used
              </th>
              <th scope="col" className="num">
                Hours
              </th>
              <th scope="col" className="num">
                Per hour
              </th>
              <th scope="col" className="num">
                Labour
              </th>
              <th scope="col" className="num">
                Fee less labour
              </th>
              <th scope="col" className="num">
                Margin
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const e = row.economics;
              const gap = marginGap(row, report);
              const expanded = open === row.orgKey;
              const negative = (e.feeLessLabourPence ?? 0) < 0;
              return (
                <Fragment key={row.orgKey}>
                  <tr>
                    <th scope="row">
                      <button
                        type="button"
                        className="row-toggle"
                        aria-expanded={expanded}
                        onClick={() => setOpen(expanded ? null : row.orgKey)}
                      >
                        {row.label ? `${row.name} · ${row.label}` : row.name}
                      </button>
                      <div className="client-sub">
                        {row.sole ? 'Only you work on it' : 'Recorded on this device'}
                      </div>
                    </th>
                    <td className="num">
                      {row.feeUsedPence === null ? '—' : pounds(row.feeUsedPence)}
                    </td>
                    <td className="num">{minutes(row.ms)}</td>
                    <td className="num">
                      {row.perHourPence === null ? '—' : pounds(row.perHourPence)}
                    </td>
                    <td className="num">{e.labourPence === null ? '—' : pounds(e.labourPence)}</td>
                    <td className={`num${negative ? ' negative' : ''}`}>
                      {e.feeLessLabourPence === null ? '—' : signed(e.feeLessLabourPence)}
                    </td>
                    <td className={`num${negative ? ' negative' : ''}`}>
                      {gap === null && e.margin !== null ? (
                        percent(e.margin)
                      ) : (
                        <span className="unavailable">{gap ?? '—'}</span>
                      )}
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="cost-detail-row">
                      <td colSpan={7}>
                        <Detail
                          row={row}
                          report={report}
                          month={month}
                          onSole={(sole) => onSole(row.orgKey, sole)}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="table-note">
        Labour is hours × the cost of an hour of staff time. Fee less labour and margin show only
        for clients you say only you work on, since time on other devices is not here.
        {report.current &&
          ` ${month} is still running, so ${report.feeDays} of ${report.monthDays} days of each fee are used.`}
      </p>
    </section>
  );
}
