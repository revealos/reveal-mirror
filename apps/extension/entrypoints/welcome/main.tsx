import '../../lib/fonts.css';
import '../../lib/theme.css';
import './welcome.css';
import { type ProviderId, providerById } from '@mirror/core';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppList } from '../../lib/AppList.tsx';
import { pageUrl } from '../../lib/links.ts';
import { Lockup } from '../../lib/Mark.tsx';
import { SmartModeSetting } from '../../lib/SmartModeSetting.tsx';

/** Joins names as "Xero, Sage and FreeAgent". */
function names(ids: readonly ProviderId[]): string {
  const list = ids.map((id) => providerById(id)?.name ?? id);
  return list.length < 2 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

function Welcome() {
  const [allowed, setAllowed] = useState<ProviderId[] | null>(null);
  const ready = (allowed?.length ?? 0) > 0;

  return (
    <main className="welcome">
      <section className="sheet">
        <Lockup size="large" byline />

        {ready ? (
          <>
            <span className="label done">Measuring {names(allowed ?? [])}</span>
            <h1>Mirror is counting your client time</h1>
            <p className="lede">
              Reload any of these tabs you already have open. Then click Mirror in your toolbar on
              any page to see today’s time.
            </p>
          </>
        ) : (
          <>
            <span className="label">One step left</span>
            <h1>See what each client really earns you per hour</h1>
            <p className="lede">
              Mirror times the work you do for each client across your accounting software and sets
              it against their fee. As you work, it shows who is worth it and who needs repricing.
            </p>
            <ul className="outcomes">
              <li>
                <strong>Earnings per hour, by client</strong>
                <span>Each fee set against the time you actually spend on that client.</span>
              </li>
              <li>
                <strong>Where the hours go</strong>
                <span>Bank reconciliation, VAT, payroll and more, for every client.</span>
              </li>
              <li>
                <strong>Who to reprice</strong>
                <span>Clients earning under your target rate, worst first.</span>
              </li>
            </ul>
          </>
        )}

        <h2 className="apps-heading">{ready ? 'Your software' : 'Which software do you use?'}</h2>
        <AppList onChange={setAllowed} />
        <SmartModeSetting />
        <div className="bring">
          <h2 className="apps-heading">Your clients</h2>
          <p>
            Bring in your clients from Sodium, Senta, Engager, BrightManager or a spreadsheet, with
            their fees where it has them. You can do this now, later or not at all.
          </p>
          <a className="button quiet-button" href={pageUrl('clients')}>
            Bring in your clients
          </a>
        </div>
        <p className="note">
          Allow each one you use; your browser asks first. Everything stays on this computer unless
          you start or join a practice. Never screens or keystrokes, and client names only as you
          give them.
        </p>
      </section>

      <p className="pin">
        Keep Mirror in reach: open the extensions menu in your browser’s toolbar and pin Mirror.
      </p>
    </main>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Welcome />
    </StrictMode>,
  );
}
