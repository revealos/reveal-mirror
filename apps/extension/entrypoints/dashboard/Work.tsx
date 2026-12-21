import { JOB_STATES, type JobState, zoneFormat, zoneParts } from '@mirror/core';
import { useState } from 'react';
import type { Report, WorkRow } from '../../lib/report.ts';
import { formatDays, STATE_LABELS } from '../../lib/states.ts';
import { formatDuration, WORKFLOW_LABELS } from '../../lib/summary.ts';

const ROWS_SHOWN = 8;

/** Whole minutes: seconds mean nothing over a run of work. */
function hours(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  return formatDuration(minutes * 60_000);
}

/** "21 Dec", "9 – 21 Dec" or "28 Nov – 4 Dec". */
function span(row: WorkRow, zone: string): string {
  const day = zoneFormat(zone, { day: 'numeric', month: 'short' });
  const a = day.format(row.start);
  const b = day.format(row.end);
  if (a === b) return a;
  const from = zoneParts(row.start, zone);
  const to = zoneParts(row.end, zone);
  const sameMonth = from.month === to.month && from.year === to.year;
  return `${sameMonth ? from.day : a} – ${b}`;
}

/**
 * Runs of work per client and task. Mirror sees when work happened and how often it was returned
 * to; whether it is done or waiting is the person's to say, and is optional.
 */
function Ask({
  row,
  onAnswer,
}: {
  row: WorkRow;
  onAnswer: (row: WorkRow, yes: boolean) => Promise<void>;
}) {
  const q = row.question;
  if (!q) return null;
  const text =
    q.kind === 'waiting'
      ? `Paused ${formatDays(q.end - q.start)}. Waiting on the client?`
      : `Nothing for ${formatDays(q.end - q.start)}. Finished?`;
  return (
    <div className="ask">
      <span>{text}</span>
      <button type="button" className="link" onClick={() => onAnswer(row, true)}>
        Yes
      </button>
      <button type="button" className="link" onClick={() => onAnswer(row, false)}>
        No
      </button>
    </div>
  );
}

export function Work({
  report,
  onState,
  onAnswer,
}: {
  report: Report;
  onState: (row: WorkRow, state: JobState) => Promise<void>;
  onAnswer: (row: WorkRow, yes: boolean) => Promise<void>;
}) {
  const [all, setAll] = useState(false);
  const rows = all ? report.work : report.work.slice(0, ROWS_SHOWN);
  return (
    <section className="card panel work-card">
      <div className="panel-head">
        <h2>Work by client and task</h2>
        <span className="meta">most recent first</span>
        {report.work.length > ROWS_SHOWN && (
          <button type="button" className="link end" onClick={() => setAll(!all)}>
            {all ? 'Fewer' : `All ${report.work.length}`}
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="empty">Work appears here once time is placed with a client.</p>
      ) : (
        <table className="table work-table">
          <thead>
            <tr>
              <th scope="col">Client</th>
              <th scope="col">Task</th>
              <th scope="col">Worked on</th>
              <th scope="col" className="num">
                Sittings
              </th>
              <th scope="col" className="num">
                Hours
              </th>
              <th scope="col" className="status-cell">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={`${row.orgKey}|${row.workflow}|${row.start}`}
                className={row.question ? 'asking' : undefined}
              >
                <th scope="row">
                  {row.name}
                  {row.label && <div className="client-sub">{row.label}</div>}
                </th>
                <td>{WORKFLOW_LABELS[row.workflow] ?? row.workflow}</td>
                <td className="dates">{span(row, report.zone)}</td>
                <td className="num">{row.sittings}</td>
                <td className="num">
                  {hours(row.ms)}
                  {row.waitingMs > 0 && (
                    <div className="client-sub">{formatDays(row.waitingMs)} waiting</div>
                  )}
                </td>
                <td className="status-cell">
                  <select
                    className="state-select"
                    aria-label={`Status of ${row.label ?? row.name}, ${WORKFLOW_LABELS[row.workflow] ?? row.workflow}`}
                    value={row.state ?? ''}
                    onChange={(e) => {
                      if (e.target.value) onState(row, e.target.value as JobState);
                    }}
                  >
                    <option value="" disabled>
                      Not marked
                    </option>
                    {JOB_STATES.map((s) => (
                      <option key={s} value={s}>
                        {STATE_LABELS[s]}
                      </option>
                    ))}
                  </select>
                  <Ask row={row} onAnswer={onAnswer} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > 0 && (
        <p className="table-note">
          Sittings are separate stretches of work on the same task; a gap of two weeks, or marking
          it done, starts a new row. Status is optional and only what you set. Mirror asks about a
          long pause or a quiet task only from when work happened, and changes nothing unless you
          answer yes.
        </p>
      )}
    </section>
  );
}
