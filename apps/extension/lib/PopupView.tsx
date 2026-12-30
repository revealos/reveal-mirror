import type { JobState } from '@mirror/core';
import type { ReactNode } from 'react';
import { ClientName, type NameClient } from './ClientName.tsx';
import type { ClientChoice } from './choices.ts';
import { DurationFigure } from './DurationFigure.tsx';
import { LiveMark, Lockup } from './Mark.tsx';
import { pausedLine } from './pause.ts';
import { QUICK_LABELS, QUICK_STATES, STATE_LABELS } from './states.ts';
import {
  formatDuration,
  minutes,
  PROVIDER_LABELS,
  type TodaySummary,
  WORKFLOW_LABELS,
} from './summary.ts';
import { type SayWorking, WorkingOn } from './WorkingOn.tsx';

function Duration({ ms, warn = false }: { ms: number; warn?: boolean }) {
  const style = warn && ms > 0 ? { color: 'var(--amber-on-dark)' } : undefined;
  return (
    <span className="figure">
      <DurationFigure ms={ms} style={style} />
    </span>
  );
}

export interface ViewProps {
  summary: TodaySummary | null;
  /** When measuring starts again by itself; null while measuring. */
  resumesAt: number | null;
  /** Null while still being checked. */
  enabled: boolean | null;
  /** Opens the page where applications are allowed. */
  onSetUp: () => void;
  /** The setup button's words. */
  enableLabel?: string;
  onTogglePause: () => void;
  onOpenDashboard: () => void;
  /** Opens the week's timesheet. */
  onOpenWeek?: () => void;
  className?: string;
  /** Shown in the header, after the status. */
  headerEnd?: ReactNode;
  /** Marks the client's task shown. Optional: nothing needs marking. */
  onMark?: (state: JobState, shown: { client: number; workflow: string }) => void;
  onName: NameClient;
  /** Clients to choose from while the page does not show its own. Null where it cannot be asked. */
  clients: ClientChoice[] | null;
  onWorking: SayWorking;
  /** Starts Mirror on a new version. Given only while one is waiting. */
  onUpdate?: (() => void) | undefined;
}

/** What Mirror is measuring now and today, shown in the toolbar popup and the panel on provider pages. */
export function PopupView({
  summary,
  resumesAt,
  enabled,
  onSetUp,
  enableLabel = 'Choose your software',
  onTogglePause,
  onOpenDashboard,
  onOpenWeek,
  className,
  headerEnd,
  onMark,
  onName,
  clients,
  onWorking,
  onUpdate,
}: ViewProps) {
  const paused = resumesAt !== null;
  const status = paused
    ? { text: 'Paused', colour: 'var(--mute)', dot: 'var(--mute-2)' }
    : enabled
      ? { text: 'Measuring', colour: 'var(--green-dark)', dot: 'var(--green)' }
      : { text: 'Not set up', colour: 'var(--mute)', dot: 'var(--mute-2)' };

  const current = summary?.current ?? null;
  const shown =
    current && current.clientRef !== null
      ? { client: current.clientRef, workflow: current.workflow }
      : null;

  return (
    <main className={`popup${className ? ` ${className}` : ''}`}>
      <header className="popup-header">
        <Lockup />
        <span className="label status" style={{ color: status.colour }}>
          <LiveMark on={status.text === 'Measuring'} colour={status.dot} />
          {status.text}
        </span>
        {headerEnd}
      </header>

      {enabled === false ? (
        <section className="card setup">
          <h1>Time per client across your accounting software</h1>
          <p className="setup-note">Never screens or keystrokes. You add client names.</p>
          <button type="button" className="button" onClick={onSetUp}>
            {enableLabel}
          </button>
        </section>
      ) : (
        <section className="strip" aria-label="Now measuring">
          <div className="now">
            <div className="quiet now-line">
              <LiveMark
                on={Boolean(current && !paused)}
                colour={current && !paused ? 'var(--green-light)' : 'var(--dark-mute)'}
              />
              {current && !paused
                ? `Now · ${PROVIDER_LABELS[current.provider] ?? current.provider} · ${WORKFLOW_LABELS[current.workflow] ?? ''}`
                : resumesAt !== null
                  ? pausedLine(resumesAt)
                  : 'Not on an enabled site'}
            </div>
            <ClientName current={current} onName={onName} />
            {current && clients && !paused && (
              <WorkingOn current={current} clients={clients} onWorking={onWorking} />
            )}
            {current?.clientName && (
              <div className="now-time">
                <span className="big">{formatDuration(current.msOnClientToday)}</span>
                <span className="sub">on this client today</span>
              </div>
            )}
          </div>
          {shown && onMark && !paused && (
            <fieldset className="mark-line" aria-label="Mark this client's task">
              {QUICK_STATES.map((state) => (
                <button
                  key={state}
                  type="button"
                  className={`mark${current?.state === state ? ' on' : ''}`}
                  aria-pressed={current?.state === state}
                  title={STATE_LABELS[state]}
                  onClick={() => onMark(state, shown)}
                >
                  {QUICK_LABELS[state] ?? STATE_LABELS[state]}
                </button>
              ))}
            </fieldset>
          )}
          <div className="hairlines three">
            <div className="stat">
              <div className="quiet">Today</div>
              <Duration ms={summary?.activeMs ?? 0} />
            </div>
            <div className="stat">
              <div className="quiet">Clients</div>
              <span className="figure">{summary?.clientCount ?? 0}</span>
            </div>
            <div className="stat">
              <div className="quiet">To check</div>
              <Duration ms={summary?.toCheckMs ?? 0} warn />
            </div>
          </div>
          {summary !== null && summary.elsewhereMs > 0 && (
            <p className="week-line elsewhere">
              {minutes(summary.elsewhereMs)} active, not counted
              <button type="button" className="week-link" onClick={onOpenDashboard}>
                Add it
              </button>
            </p>
          )}
          {onOpenWeek && (
            <p className="week-line">
              This week so far <strong>{formatDuration(summary?.weekMs ?? 0)}</strong>
              <button type="button" className="week-link" onClick={onOpenWeek}>
                Your week
              </button>
            </p>
          )}
        </section>
      )}

      {enabled !== false && (
        <div className="actions">
          <div className="row">
            <button
              type="button"
              className="button quiet-button"
              disabled={!enabled}
              onClick={onTogglePause}
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button type="button" className="button" onClick={onOpenDashboard}>
              Open dashboard
            </button>
          </div>
          {onUpdate ? (
            <p className="footnote update-note">
              A new version is ready.{' '}
              <button type="button" className="link" onClick={onUpdate}>
                Update now
              </button>
            </p>
          ) : (
            <p className="footnote">
              {summary?.inPractice
                ? 'Client time is shared with your practice'
                : 'Stored on this device only'}
            </p>
          )}
        </div>
      )}
    </main>
  );
}
