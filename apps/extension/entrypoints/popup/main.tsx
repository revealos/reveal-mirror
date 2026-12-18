import '../../lib/theme.css';
import './popup.css';
import { XERO_HOSTS } from '@mirror/core';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { openMirrorDB } from '../../lib/db.ts';
import type { Message } from '../../lib/messages.ts';
import {
  formatDuration,
  PROVIDER_LABELS,
  type TodaySummary,
  todaySummary,
  WORKFLOW_LABELS,
} from '../../lib/summary.ts';

const XERO_ORIGINS = XERO_HOSTS.map((host) => `https://${host}/*`);
const REFRESH_MS = 5000;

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

function Popup() {
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [paused, setPaused] = useState(false);
  const [xeroEnabled, setXeroEnabled] = useState<boolean | null>(null);

  const refresh = useCallback(async () => {
    const db = await openMirrorDB();
    setSummary(await todaySummary(db, Date.now()));
    db.close();
    setPaused(Boolean((await browser.storage.local.get('paused')).paused));
    setXeroEnabled(await browser.permissions.contains({ origins: XERO_ORIGINS }));
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const send = async (message: Message) => {
    await browser.runtime.sendMessage(message);
    setTimeout(refresh, 300);
  };

  const enableXero = async () => {
    // Must run directly from the click so the browser shows its own permission prompt.
    const granted = await browser.permissions.request({ origins: XERO_ORIGINS });
    setXeroEnabled(granted);
  };

  const openDashboard = () =>
    browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });

  const status = paused
    ? { text: 'Paused', colour: 'var(--mute)', dot: 'var(--mute-2)' }
    : xeroEnabled
      ? { text: 'Recording', colour: 'var(--green-dark)', dot: 'var(--green)' }
      : { text: 'Not set up', colour: 'var(--mute)', dot: 'var(--mute-2)' };

  const current = summary?.current ?? null;

  return (
    <main className="popup">
      <header className="popup-header">
        <span className="wordmark">Mirror</span>
        <span className="label status" style={{ color: status.colour }}>
          <span
            className={`dot${status.text === 'Recording' ? ' pulse' : ''}`}
            style={{ background: status.dot }}
          />
          {status.text}
        </span>
      </header>

      {xeroEnabled === false ? (
        <section className="card setup">
          <span className="label" style={{ color: 'var(--mute)' }}>
            Before Mirror records
          </span>
          <h1>Time per client and task, kept on this computer</h1>
          <ul>
            <li>
              <span>Time, client, task</span>
              <span className="label" style={{ color: 'var(--green-dark)' }}>
                Recorded
              </span>
            </li>
            <li>
              <span>Screens or keystrokes</span>
              <span className="label" style={{ color: 'var(--mute-2)' }}>
                Never
              </span>
            </li>
            <li>
              <span>Client names</span>
              <span className="label" style={{ color: 'var(--mute-2)' }}>
                You add them
              </span>
            </li>
          </ul>
          <button type="button" className="button" onClick={enableXero}>
            Record Xero
          </button>
          <p className="setup-note">Your browser asks first. Other software comes next.</p>
        </section>
      ) : (
        <section className="strip" aria-label="Now recording">
          <div className="now">
            <div className="quiet now-line">
              <span
                className={`dot${current && !paused ? ' pulse' : ''}`}
                style={{
                  background: current && !paused ? 'var(--green-light)' : 'var(--dark-mute)',
                }}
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

      <div className="actions">
        <div className="row">
          <button
            type="button"
            className="button quiet-button"
            disabled={!xeroEnabled}
            onClick={() => send({ type: paused ? 'resume' : 'pause' })}
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" className="button" onClick={openDashboard}>
            Open dashboard
          </button>
        </div>
        <p className="footnote">Stored on this device only</p>
      </div>
    </main>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Popup />
    </StrictMode>,
  );
}
