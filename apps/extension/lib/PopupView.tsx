import type { ReactNode } from 'react';
import { LiveMark, Lockup } from './Mark.tsx';
import { formatDuration, PROVIDER_LABELS, type TodaySummary, WORKFLOW_LABELS } from './summary.ts';

function Duration({ ms, warn = false }: { ms: number; warn?: boolean }) {
  const minutes = Math.floor(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const style = warn && ms > 0 ? { color: 'var(--amber-on-dark)' } : undefined;
  return (
    <span className="figure">
      {h > 0 && (
        <>
          <span style={style}>{h}</span>
          <span className="unit">h</span>
        </>
      )}
      <span style={style}>{h > 0 ? String(m).padStart(2, '0') : m}</span>
      <span className="unit">m</span>
    </span>
  );
}

export interface ViewProps {
  summary: TodaySummary | null;
  paused: boolean;
  /** Null while still being checked. */
  xeroEnabled: boolean | null;
  onEnableXero: () => void;
  /** The setup button's words. */
  enableLabel?: string;
  onTogglePause: () => void;
  onOpenDashboard: () => void;
  className?: string;
  /** Shown in the header, after the status. */
  headerEnd?: ReactNode;
}

/** What Mirror is recording now and today, shown in the toolbar popup and the panel on provider pages. */
export function PopupView({
  summary,
  paused,
  xeroEnabled,
  onEnableXero,
  enableLabel = 'Record Xero',
  onTogglePause,
  onOpenDashboard,
  className,
  headerEnd,
}: ViewProps) {
  const status = paused
    ? { text: 'Paused', colour: 'var(--mute)', dot: 'var(--mute-2)' }
    : xeroEnabled
      ? { text: 'Recording', colour: 'var(--green-dark)', dot: 'var(--green)' }
      : { text: 'Not set up', colour: 'var(--mute)', dot: 'var(--mute-2)' };

  const current = summary?.current ?? null;

  return (
    <main className={`popup${className ? ` ${className}` : ''}`}>
      <header className="popup-header">
        <Lockup />
        <span className="label status" style={{ color: status.colour }}>
          <LiveMark on={status.text === 'Recording'} colour={status.dot} />
          {status.text}
        </span>
        {headerEnd}
      </header>

      {xeroEnabled === false ? (
        <section className="card setup">
          <h1>Time per client in Xero, kept on this computer</h1>
          <p className="setup-note">Never screens or keystrokes. You add client names.</p>
          <button type="button" className="button" onClick={onEnableXero}>
            {enableLabel}
          </button>
        </section>
      ) : (
        <section className="strip" aria-label="Now recording">
          <div className="now">
            <div className="quiet now-line">
              <LiveMark
                on={Boolean(current && !paused)}
                colour={current && !paused ? 'var(--green-light)' : 'var(--dark-mute)'}
              />
              {current && !paused
                ? `Now · ${PROVIDER_LABELS[current.provider] ?? current.provider} · ${WORKFLOW_LABELS[current.workflow] ?? ''}`
                : paused
                  ? 'Paused'
                  : 'Not on an enabled site'}
            </div>
            <div className="now-client">
              {current ? (
                current.clientName ? (
                  <>
                    <span className="client">{current.clientName}</span>
                    {current.clientLabel && (
                      <span className="client-label">{current.clientLabel}</span>
                    )}
                  </>
                ) : (
                  <span className="client unplaced">Not placed · to check</span>
                )
              ) : (
                <span className="client idle">—</span>
              )}
            </div>
            {current?.clientName && (
              <div className="now-time">
                <span className="big">{formatDuration(current.msOnClientToday)}</span>
                <span className="sub">on this client today</span>
              </div>
            )}
          </div>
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
        </section>
      )}

      {xeroEnabled !== false && (
        <div className="actions">
          <div className="row">
            <button
              type="button"
              className="button quiet-button"
              disabled={!xeroEnabled}
              onClick={onTogglePause}
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button type="button" className="button" onClick={onOpenDashboard}>
              Open dashboard
            </button>
          </div>
          <p className="footnote">Stored on this device only</p>
        </div>
      )}
    </main>
  );
}
