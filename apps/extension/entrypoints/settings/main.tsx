import '../../lib/fonts.css';
import '../../lib/theme.css';
import '../dashboard/dashboard.css';
import '../../lib/pages.css';
import { DEFAULT_ZONE } from '@mirror/core';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppList } from '../../lib/AppList.tsx';
import { type ContactDetails, clearContact, loadContact } from '../../lib/contact.ts';
import { practiceZone, setPracticeZone } from '../../lib/db.ts';
import { type InvitationState, loadInvitations, saveInvitations } from '../../lib/invitations.ts';
import { LINKS } from '../../lib/links.ts';
import { PRACTICE_URL, SHARED_URL } from '../../lib/net/practice.ts';
import { type LogEntry, REQUESTS_URL, requestLog } from '../../lib/net/requests.ts';
import { PageHeader, SiteFooter } from '../../lib/PageChrome.tsx';
import { RequestSheet, type SheetRequest } from '../../lib/RequestSheet.tsx';
import { SmartModeSetting } from '../../lib/SmartModeSetting.tsx';
import { useDb } from '../../lib/useDb.ts';
import { PracticeSetting } from './Practice.tsx';
import './practice.css';

const WHEN = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** Every zone the browser knows, with the practice's current one kept even if it is not listed. */
function zoneChoices(current: string): string[] {
  const zones = Intl.supportedValuesOf?.('timeZone') ?? [DEFAULT_ZONE];
  return zones.includes(current) ? zones : [current, ...zones];
}

function Settings() {
  const db = useDb();
  const [contact, setContact] = useState<ContactDetails | null>(null);
  const [invitations, setInvitations] = useState<InvitationState | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [zone, setZone] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetRequest | null>(null);

  const refresh = useCallback(async () => {
    const d = await db();
    setContact(await loadContact(d));
    setInvitations(await loadInvitations(d));
    setLog(await requestLog(d));
    setZone(await practiceZone(d));
  }, [db]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const change = async (patch: Partial<InvitationState>) => {
    if (!invitations) return;
    const next = { ...invitations, ...patch };
    setInvitations(next);
    await saveInvitations(await db(), next);
  };

  return (
    <div className="page narrow">
      <PageHeader
        current="settings"
        onDiscuss={() => setSheet({ kind: 'review', mode: 'video', source: 'help-menu' })}
      />
      <h1 className="page-title">Settings</h1>

      <section className="card setting" aria-labelledby="software">
        <h2 id="software">Your software</h2>
        <AppList removable />
        <span className="hint">
          Mirror reads only the applications allowed here. Removing one stops it at once; time
          already measured stays until you delete it.
        </span>
      </section>

      <section className="card setting" aria-labelledby="zone">
        <h2 id="zone">Time zone</h2>
        {zone && (
          <label className="setting-row">
            <span>Days, weeks and months follow</span>
            <select
              className="zone-select"
              value={zone}
              onChange={async (e) => {
                await setPracticeZone(await db(), e.target.value);
                await refresh();
              }}
            >
              {zoneChoices(zone).map((z) => (
                <option key={z} value={z}>
                  {z.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="hint">
          Set this to where the practice works, so a day ends at its midnight. UK clock changes are
          handled for you.
        </span>
      </section>

      <section className="card setting" aria-labelledby="practice">
        <h2 id="practice">Practice</h2>
        <PracticeSetting db={db} onLog={refresh} />
      </section>

      <section className="card setting" aria-labelledby="smart">
        <h2 id="smart">Recognising pages</h2>
        <SmartModeSetting />
        <span className="hint">Most pages are recognised from their address either way.</span>
      </section>

      <section className="card setting" aria-labelledby="contact">
        <h2 id="contact">Your contact details on this computer</h2>
        {contact ? (
          <>
            <div className="setting-row">
              <span>
                {[contact.name, contact.email, contact.practice, contact.role, contact.phone]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <button
                type="button"
                className="small-button"
                onClick={async () => {
                  await clearContact(await db());
                  await refresh();
                }}
              >
                Clear from this computer
              </button>
            </div>
            <span className="hint">
              Kept only so you don’t retype them. Reveal holds what you sent with each request; to
              have that deleted, write to <a href={`mailto:${LINKS.email}`}>{LINKS.email}</a>.
            </span>
          </>
        ) : (
          <span style={{ color: 'var(--mute)' }}>None stored.</span>
        )}
      </section>

      <section className="card setting" aria-labelledby="suggestions">
        <h2 id="suggestions">Suggestions from Reveal</h2>
        {invitations && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={invitations.on}
                onChange={(e) => change({ on: e.target.checked })}
              />
              Show an occasional invitation, such as a free review. At most one a week.
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={!invitations.bandHidden}
                onChange={(e) => change({ bandHidden: !e.target.checked })}
              />
              Show Reveal at the foot of the dashboard
            </label>
          </>
        )}
        <span className="hint">
          Help, the footer and the report footer always link to Reveal. Email newsletters are
          managed from the link in any Reveal email.
        </span>
      </section>

      <section className="card setting" aria-labelledby="requests">
        <h2 id="requests">Requests Mirror has made</h2>
        {log.length === 0 ? (
          <span style={{ color: 'var(--mute)' }}>
            None in the last 90 days, or since you last deleted everything.
          </span>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">To</th>
                <th scope="col">What</th>
                <th scope="col">Result</th>
              </tr>
            </thead>
            <tbody>
              {log.map((e) => (
                <tr key={`${e.at}-${e.what}`}>
                  <th scope="row">{WHEN.format(e.at)}</th>
                  <td>{e.host}</td>
                  <td>{e.what}</td>
                  <td>{e.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <span className="hint">
          {new URL(REQUESTS_URL).host} is the only server Mirror can contact: when you press Send on
          a request, and, in a practice, once a day to add to its sealed total at{' '}
          {new URL(PRACTICE_URL).pathname}, and, only if the practice owner shares the practice’s
          monthly hours per activity, at {new URL(SHARED_URL).pathname}. Each is listed here for 90
          days. The check is in{' '}
          <a href={LINKS.source} target="_blank" rel="noreferrer">
            Mirror’s public source code
          </a>
          .
        </span>
      </section>

      <SiteFooter />
      <RequestSheet
        request={sheet}
        db={db}
        onClose={() => {
          setSheet(null);
          refresh();
        }}
      />
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Settings />
    </StrictMode>,
  );
}
