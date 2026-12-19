import '../../lib/fonts.css';
import '../../lib/theme.css';
import './popup.css';
import { XERO_HOSTS } from '@mirror/core';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { openMirrorDB } from '../../lib/db.ts';
import type { Message } from '../../lib/messages.ts';
import { PopupView } from '../../lib/PopupView.tsx';
import { type TodaySummary, todaySummary } from '../../lib/summary.ts';

const XERO_ORIGINS = XERO_HOSTS.map((host) => `https://${host}/*`);
const REFRESH_MS = 5000;

interface PopupState {
  summary: TodaySummary;
  paused: boolean;
  xeroEnabled: boolean;
}

function Popup() {
  // Everything is read before anything is drawn, so the popup never shows one view and then
  // another.
  const [state, setState] = useState<PopupState | null>(null);

  const refresh = useCallback(async () => {
    const [summary, stored, xeroEnabled] = await Promise.all([
      openMirrorDB().then(async (db) => {
        const result = await todaySummary(db, Date.now());
        db.close();
        return result;
      }),
      browser.storage.local.get('paused'),
      browser.permissions.contains({ origins: XERO_ORIGINS }),
    ]);
    setState({ summary, paused: Boolean(stored.paused), xeroEnabled });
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
    await browser.permissions.request({ origins: XERO_ORIGINS });
    await refresh();
  };

  const openDashboard = () =>
    browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });

  if (!state) return null;
  const { summary, paused, xeroEnabled } = state;
  return (
    <PopupView
      summary={summary}
      paused={paused}
      xeroEnabled={xeroEnabled}
      onEnableXero={enableXero}
      onTogglePause={() => send({ type: paused ? 'resume' : 'pause' })}
      onOpenDashboard={openDashboard}
    />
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
