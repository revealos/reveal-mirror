import '../../lib/fonts.css';
import '../../lib/theme.css';
import '../dashboard/dashboard.css';
import '../../lib/pages.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LINKS, pageUrl, REPLIER } from '../../lib/links.ts';
import { PageHeader, SiteFooter } from '../../lib/PageChrome.tsx';
import { Recommend } from '../../lib/Recommend.tsx';
import { RequestSheet, type SheetRequest } from '../../lib/RequestSheet.tsx';
import { useDb } from '../../lib/useDb.ts';

const GUIDES = [
  { title: 'What Mirror measures, and what it never does', href: LINKS.privacyModel },
];

function Help() {
  const db = useDb();
  const [sheet, setSheet] = useState<SheetRequest | null>(null);
  const discuss = () => setSheet({ kind: 'review', mode: 'video', source: 'help-menu' });

  useEffect(() => {
    // The page is drawn after the browser looked for the place the address names.
    if (location.hash === '#recommend') document.getElementById('recommend')?.scrollIntoView();
    if (location.hash === '#talk') setSheet({ kind: 'review', mode: 'video', source: 'help-menu' });
  }, []);

  const setup = (mode: SheetRequest['mode']) =>
    setSheet({ kind: 'setup', mode, source: 'help-page' });

  return (
    <div className="page narrow">
      <PageHeader onDiscuss={discuss} />
      <h1 className="page-title">Help</h1>

      <div className="two-up">
        <section className="card list-card" aria-labelledby="guides">
          <span id="guides" className="label">
            Read more
          </span>
          {GUIDES.map((g) => (
            <a key={g.title} href={g.href} target="_blank" rel="noreferrer">
              {g.title}
            </a>
          ))}
        </section>
        <section className="card list-card" aria-labelledby="about">
          <span id="about" className="label">
            About
          </span>
          <span>Mirror by Reveal · version {browser.runtime.getManifest().version}</span>
          <span style={{ color: 'var(--mute)' }}>
            Free and open source under the MIT licence. Made by Reveal Technologies Ltd.
          </span>
          <a href={LINKS.source} target="_blank" rel="noreferrer">
            Source code and privacy model
          </a>
          <a href={pageUrl('reveal')}>About Reveal</a>
        </section>
      </div>

      <section id="setup" className="strip offer" aria-labelledby="setup-title">
        <span className="label">Free implementation help</span>
        <strong id="setup-title">
          “Want help getting Mirror running across your practice? I’ll help you get set up for
          free.”
        </strong>
        <span className="quiet">
          {REPLIER.fullName}, {REPLIER.role}
        </span>
        <div className="actions">
          <button type="button" className="button on-dark-button" onClick={() => setup('callback')}>
            Request a callback
          </button>
          <button type="button" className="button quiet-dark-button" onClick={() => setup('email')}>
            Ask by email
          </button>
          <button type="button" className="button quiet-dark-button" onClick={() => setup('video')}>
            Arrange a 20-minute session
          </button>
        </div>
      </section>

      <Recommend />

      <section className="card inline-card" id="talk">
        <div>
          <strong>Rather just write?</strong>
          <span style={{ color: 'var(--mute)' }}>
            Opens your own email. {REPLIER.name} reads every message.
          </span>
        </div>
        <a className="small-button" href={`mailto:${LINKS.email}`}>
          {LINKS.email}
        </a>
      </section>

      <SiteFooter />
      <RequestSheet request={sheet} db={db} onClose={() => setSheet(null)} />
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Help />
    </StrictMode>,
  );
}
