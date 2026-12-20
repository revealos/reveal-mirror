import '../../lib/fonts.css';
import '../../lib/theme.css';
import './welcome.css';
import { XERO_HOSTS } from '@mirror/core';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Lockup } from '../../lib/Mark.tsx';

const XERO_ORIGINS = XERO_HOSTS.map((host) => `https://${host}/*`);

function Welcome() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    browser.permissions.contains({ origins: XERO_ORIGINS }).then(setEnabled);
  }, []);

  const enableXero = async () => {
    // Must run directly from the click so the browser shows its own permission prompt.
    const granted = await browser.permissions.request({ origins: XERO_ORIGINS });
    setEnabled(granted);
    setDeclined(!granted);
  };

  return (
    <main className="welcome">
      <section className="sheet">
        <Lockup size="large" byline />

        {enabled ? (
          <>
            <span className="label done">Xero is connected</span>
            <h1>Mirror is counting your client time</h1>
            <p className="lede">
              Reload any Xero tabs you already have open. Then click Mirror in your toolbar on any
              page to see today’s time. More accounting software is on the way.
            </p>
            <a className="button" href="https://go.xero.com/">
              Open Xero
            </a>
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
            <button
              type="button"
              className="button"
              onClick={enableXero}
              disabled={enabled === null}
            >
              Start with Xero
            </button>
            <p className="note">
              {declined
                ? 'Nothing was turned on. Click Start with Xero again whenever you are ready.'
                : 'Xero is the first; more accounting software is on the way. Your browser asks first, and everything stays on this computer: never screens or keystrokes, and you add client names yourself.'}
            </p>
          </>
        )}
      </section>

      <p className="pin">
        Keep Mirror in reach: click the puzzle piece in Chrome’s toolbar, then the pin beside
        Mirror.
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
