import font400 from '@fontsource/space-grotesk/files/space-grotesk-latin-400-normal.woff2?inline';
import font500 from '@fontsource/space-grotesk/files/space-grotesk-latin-500-normal.woff2?inline';
import font600 from '@fontsource/space-grotesk/files/space-grotesk-latin-600-normal.woff2?inline';
import font700 from '@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff2?inline';
import { useCallback, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import popupCss from '../entrypoints/popup/popup.css?inline';
import type { Message, PanelState } from './messages.ts';
import { PopupView } from './PopupView.tsx';
import panelCss from './panel.css?inline';
import themeCss from './theme.css?inline';

const REFRESH_MS = 2000;
/** Events made by typing, which the browser would pass on to the page around the panel. */
const TYPING = [
  'beforeinput',
  'input',
  'copy',
  'cut',
  'paste',
  'compositionstart',
  'compositionupdate',
  'compositionend',
];
/** Events kept from the page before it can act: its shortcut keys, and dialogs that hold the keyboard. */
const KEYS_AND_FOCUS = ['keydown', 'keypress', 'keyup', 'focusin', 'focusout'];

/**
 * The typeface travels inside the script, so showing the panel loads nothing from the network and
 * needs no extra permission. It is registered under its own name so it cannot affect the page.
 */
function addFonts() {
  // The panel's script runs again on every click; the typeface is added once per page.
  if ([...document.fonts].some((face) => face.family === 'Mirror Grotesk')) return;
  const faces: [string, string][] = [
    ['400', font400],
    ['500', font500],
    ['600', font600],
    ['700', font700],
  ];
  for (const [weight, url] of faces) {
    // Loaded from bytes rather than an address, so the page's own security rules do not apply.
    const bytes = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    const face = new FontFace('Mirror Grotesk', bytes.buffer, { weight });
    document.fonts.add(face);
    face.load().catch(() => {});
  }
}

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M1.5 1.5l9 9M10.5 1.5l-9 9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Panel({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<PanelState | null>(null);

  const refresh = useCallback(async () => {
    // In a tab nobody is looking at, the client measured is another tab's.
    if (document.hidden) return;
    const next = (await browser.runtime
      .sendMessage({ type: 'panel-state' } satisfies Message)
      .catch(() => null)) as PanelState | null;
    if (next) setState(next);
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const send = async (message: Message) => {
    await browser.runtime.sendMessage(message).catch(() => {});
    setTimeout(refresh, 300);
  };

  // Nothing is drawn until the first answer arrives, so the panel never shows one view and then
  // another.
  if (!state) return null;
  return (
    <PopupView
      className="panel surface"
      summary={state.summary}
      resumesAt={state.resumesAt}
      enabled={state.enabled}
      enableLabel="Set up Mirror"
      onSetUp={() => {
        send({ type: 'open-welcome' });
        onClose();
      }}
      onTogglePause={() => send({ type: state.resumesAt !== null ? 'resume' : 'pause' })}
      onMark={(mark, shown) => send({ type: 'mark-state', state: mark, ...shown })}
      onName={async (client, name) => {
        const kept = await browser.runtime
          .sendMessage({ type: 'name-client', client, name } satisfies Message)
          .catch(() => false);
        // Shown before the box closes, so the old name does not appear for a moment.
        await refresh();
        return kept === true;
      }}
      clients={state.clients}
      onWorking={async (said) => {
        const kept = await browser.runtime
          .sendMessage({ type: 'working', ...said } satisfies Message)
          .catch(() => false);
        await refresh();
        return kept === true;
      }}
      onUpdate={
        state.update
          ? () => {
              send({ type: 'update-now' });
              onClose();
            }
          : undefined
      }
      onOpenDashboard={() => {
        send({ type: 'open-dashboard' });
        onClose();
      }}
      onOpenWeek={() => {
        send({ type: 'open-week' });
        onClose();
      }}
      headerEnd={
        <button type="button" className="panel-close" aria-label="Close Mirror" onClick={onClose}>
          <CloseIcon />
        </button>
      }
    />
  );
}

/**
 * Shows and hides the panel. It lives in a closed shadow root so the page's styles cannot change it
 * and its styles cannot change the page.
 */
export function createPanel() {
  let host: HTMLElement | null = null;
  let root: Root | null = null;
  let inside: ShadowRoot | null = null;

  const outside = (event: Event) => {
    if (host && !event.composedPath().includes(host)) close();
  };
  /**
   * Keeps what is typed in the panel from the page. The page sees only that something happened in
   * Mirror's element, not that it was a box to type in, so its shortcut keys would act on it and a
   * dialog could take the keyboard back. A listener the page put on the window itself still hears.
   */
  const guard = (event: Event) => {
    const other = event instanceof FocusEvent ? event.relatedTarget : null;
    if (!host || (event.target !== host && other !== host)) return;
    // Escape goes on, to close the box or the panel.
    if (event instanceof KeyboardEvent && event.key === 'Escape') return;
    event.stopImmediatePropagation();
  };
  const onKey = (event: KeyboardEvent) => {
    // In the box that names a client, Escape closes the box and leaves the panel.
    if (event.key === 'Escape' && !inside?.activeElement?.closest('.name-box, .new-client'))
      close();
  };

  function close() {
    if (!host) return;
    root?.unmount();
    host.remove();
    host = null;
    root = null;
    inside = null;
    for (const type of KEYS_AND_FOCUS) window.removeEventListener(type, guard, true);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
  }

  function open() {
    addFonts();
    host = document.createElement('mirror-panel');
    host.style.all = 'initial';
    const shadow = host.attachShadow({ mode: 'closed' });
    inside = shadow;
    for (const type of KEYS_AND_FOCUS) window.addEventListener(type, guard, true);
    // These reach the panel first, which needs them, and go no further. So does Escape in the box.
    for (const type of [...TYPING, 'keydown']) {
      host.addEventListener(type, (event) => event.stopPropagation());
    }
    // A constructed stylesheet, which pages that forbid inline styles still allow.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`${themeCss}\n${popupCss}\n${panelCss}`);
    shadow.adoptedStyleSheets = [sheet];
    const mount = document.createElement('div');
    shadow.append(mount);
    document.documentElement.append(host);
    root = createRoot(mount);
    root.render(<Panel onClose={close} />);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', onKey, true);
  }

  return {
    toggle: () => (host ? close() : open()),
    close,
  };
}
