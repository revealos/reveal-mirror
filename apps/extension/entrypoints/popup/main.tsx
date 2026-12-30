import '../../lib/fonts.css';
import '../../lib/theme.css';
import './popup.css';
import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { anyAppAllowed } from '../../lib/apps.ts';
import { type ClientChoice, clientChoices } from '../../lib/choices.ts';
import { openMirrorDB } from '../../lib/db.ts';
import type { Message } from '../../lib/messages.ts';
import { PopupView } from '../../lib/PopupView.tsx';
import { PAUSED, resumesAt } from '../../lib/pause.ts';
import { type TodaySummary, todaySummary } from '../../lib/summary.ts';
import { useUpdate } from '../../lib/UpdateLine.tsx';

const REFRESH_MS = 5000;

interface PopupState {
  summary: TodaySummary;
  clients: ClientChoice[];
  resumesAt: number | null;
  enabled: boolean;
}

function Popup() {
  // Everything is read before anything is drawn, so the popup never shows one view and then
  // another.
  const [state, setState] = useState<PopupState | null>(null);
  const update = useUpdate();

  const refresh = useCallback(async () => {
    const [{ summary, clients }, stored, enabled] = await Promise.all([
      openMirrorDB().then(async (db) => {
        const summary = await todaySummary(db, Date.now());
        const result = { summary, clients: await clientChoices(db) };
        db.close();
        return result;
      }),
      browser.storage.local.get(PAUSED),
      anyAppAllowed(),
    ]);
    setState({ summary, clients, resumesAt: resumesAt(stored[PAUSED], Date.now()), enabled });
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

  const setUp = () => browser.tabs.create({ url: browser.runtime.getURL('/welcome.html') });

  const openDashboard = () =>
    browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });
  const openWeek = () =>
    browser.tabs.create({ url: browser.runtime.getURL('/week.html?week=this') });

  if (!state) return null;
  const { summary, enabled } = state;
  return (
    <PopupView
      summary={summary}
      resumesAt={state.resumesAt}
      enabled={enabled}
      onSetUp={setUp}
      onTogglePause={() => send({ type: state.resumesAt !== null ? 'resume' : 'pause' })}
      onMark={(state, shown) => send({ type: 'mark-state', state, ...shown })}
      onName={async (client, name) => {
        const kept = await browser.runtime
          .sendMessage({ type: 'name-client', client, name } satisfies Message)
          .catch(() => false);
        // The name is kept or not by now, whether or not the popup can be drawn again.
        await refresh().catch(() => {});
        return kept === true;
      }}
      clients={state.clients}
      onWorking={async (said) => {
        const kept = await browser.runtime
          .sendMessage({ type: 'working', ...said } satisfies Message)
          .catch(() => false);
        await refresh().catch(() => {});
        return kept === true;
      }}
      onUpdate={update ? () => send({ type: 'update-now' }) : undefined}
      onOpenDashboard={openDashboard}
      onOpenWeek={openWeek}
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
