import '../../lib/fonts.css';
import '../../lib/theme.css';
import '../dashboard/dashboard.css';
import '../../lib/pages.css';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LINKS, REPLIER } from '../../lib/links.ts';
import { Mark } from '../../lib/Mark.tsx';
import { PageHeader, SiteFooter } from '../../lib/PageChrome.tsx';
import { RequestSheet, type SheetRequest } from '../../lib/RequestSheet.tsx';
import { useDb } from '../../lib/useDb.ts';

function AboutReveal() {
  const db = useDb();
  const [sheet, setSheet] = useState<SheetRequest | null>(null);
  const talk = (source: string) => setSheet({ kind: 'review', mode: 'video', source });

  return (
    <div className="page narrow">
      <PageHeader onDiscuss={() => talk('help-menu')} />
      <section className="card about" aria-labelledby="about-title">
        <div className="about-main">
          <span className="wordmark-row">
            <span className="tile" style={{ width: 34, height: 34, borderRadius: 9 }}>
              <Mark width={24} />
            </span>
            <span className="wordmark">Reveal</span>
          </span>
          <h2 id="about-title">Spend less time chasing clients for paperwork</h2>
          <p>
            Reveal retrieves missing invoices and receipts on your clients’ behalf, from the places
            they already live, so your practice can close month-end sooner and free up capacity.
          </p>
          <div className="actions">
            <a className="button" href={LINKS.tryReveal} target="_blank" rel="noreferrer">
              Try Reveal free
            </a>
            <button
              type="button"
              className="button quiet-button"
              onClick={() => talk('about-reveal')}
            >
              Talk to {REPLIER.name} first
            </button>
          </div>
          <span className="hint">
            No card needed. Try Reveal free opens Reveal’s sign-up page in a new tab; Mirror sends
            nothing to Reveal when you click it.
          </span>
        </div>
        <div className="about-points">
          <div>
            <strong>Mirror and Reveal are separate</strong>
            Mirror is free, open source and stays useful whether or not you ever use Reveal.
          </div>
          <div>
            <strong>Reveal can’t read your clients’ figures</strong>
            If your practice keeps a total, it is sealed before it is sent, and only the practice
            can open it. Starting with Reveal starts from nothing.
          </div>
          <div>
            <strong>Made by the same team</strong>
            Reveal Technologies Ltd. Questions: <a href={`mailto:${LINKS.email}`}>{LINKS.email}</a>
          </div>
        </div>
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
      <AboutReveal />
    </StrictMode>,
  );
}
