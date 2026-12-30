import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { LINKS, pageUrl, REPLIER } from './links.ts';
import { Lockup, Mark } from './Mark.tsx';
import { UpdateLine } from './UpdateLine.tsx';

function Chevron() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M3 4.5l3 3 3-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Everything about getting help and about Reveal, in one place. `onDiscuss` opens the request form
 * on the same page; without it the item goes to the Help page.
 */
export function HelpMenu({ onDiscuss }: { onDiscuss?: () => void }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    wrap.current?.querySelector<HTMLAnchorElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const onMenuKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [
      ...(wrap.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]') ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLAnchorElement);
    const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div className="menu-wrap" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="small-button menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Help
        <Chevron />
      </button>
      {open && (
        <div className="menu glass" role="menu" aria-label="Help" onKeyDown={onMenuKey}>
          <a role="menuitem" href={`${pageUrl('help')}#setup`}>
            <span className="mt">Help setting up your practice</span>
            <span className="md">Free, with {REPLIER.name} from Reveal</span>
          </a>
          <a
            role="menuitem"
            href={`${pageUrl('help')}#talk`}
            onClick={(e) => {
              if (!onDiscuss) return;
              e.preventDefault();
              setOpen(false);
              onDiscuss();
            }}
          >
            <span className="mt">Discuss my results</span>
            <span className="md">
              15 minutes with {REPLIER.name}, {REPLIER.role}
            </span>
          </a>
          <hr />
          <a role="menuitem" href={`${pageUrl('help')}#recommend`}>
            <span className="mt">Recommend Mirror</span>
            <span className="md">A message to copy or email</span>
          </a>
          <a role="menuitem" href={pageUrl('reveal')}>
            <span className="mt">Try Reveal</span>
            <span className="md">Document retrieval for practices</span>
          </a>
          <a role="menuitem" href={pageUrl('settings')}>
            <span className="mt">Privacy and what Mirror sends</span>
            <span className="md">Requests from the last 90 days</span>
          </a>
          <a role="menuitem" href={`mailto:${LINKS.email}`}>
            <span className="mt">{LINKS.email}</span>
            <span className="md">Opens your email</span>
          </a>
        </div>
      )}
    </div>
  );
}

/** The top of every Mirror page. `children` go before Settings and Help. */
export function PageHeader({
  children,
  onDiscuss,
  current,
}: {
  children?: ReactNode;
  onDiscuss?: () => void;
  current?: 'settings';
}) {
  return (
    <>
      <header className="top">
        <a
          href={pageUrl('dashboard')}
          aria-label="Mirror dashboard"
          style={{ textDecoration: 'none' }}
        >
          <Lockup size="large" />
        </a>
        <div className="top-right">
          {children}
          <a
            className="small-button"
            href={pageUrl('settings')}
            aria-current={current === 'settings' ? 'page' : undefined}
          >
            Settings
          </a>
          <HelpMenu onDiscuss={onDiscuss} />
        </div>
      </header>
      <UpdateLine />
    </>
  );
}

export function SiteFooter({ note }: { note?: string }) {
  return (
    <footer className="site-foot">
      <span className="maker">
        <Mark width={14} />
        Mirror by Reveal
        {note && <span style={{ color: 'var(--mute)', fontWeight: 400 }}>· {note}</span>}
      </span>
      <nav className="foot-nav" aria-label="About Mirror">
        <a href={pageUrl('help')}>Help</a>
        <a href={`${pageUrl('help')}#recommend`}>Recommend Mirror</a>
        <a href={pageUrl('settings')}>Privacy</a>
        <a href={pageUrl('reveal')}>About Reveal</a>
        <a href={`mailto:${LINKS.email}`}>{LINKS.email}</a>
      </nav>
    </footer>
  );
}

/** A sentence about Reveal at the foot of the dashboard, below the work. Hidden for good by ×. */
export function RevealBand({ onHide }: { onHide: () => void }) {
  return (
    <section className="card reveal-band" aria-label="From the makers of Mirror">
      <span className="tile">
        <Mark width={26} />
      </span>
      <div className="band-text">
        <span className="label" style={{ color: 'var(--mute)' }}>
          From the makers of Mirror
        </span>
        <span className="band-title">Spend less time chasing clients for paperwork.</span>
        <span className="band-body">
          Reveal retrieves missing invoices and receipts on your clients’ behalf, helping your
          practice close month-end sooner.
        </span>
      </div>
      <div className="band-actions">
        <a className="small-button" href={pageUrl('reveal')}>
          Try Reveal
        </a>
        <button
          type="button"
          className="x"
          aria-label="Hide this from the dashboard"
          onClick={onHide}
        >
          <CloseIcon />
        </button>
      </div>
    </section>
  );
}
