import { type ProviderId, QUICKBOOKS_HOSTS, SAGE_HOSTS, XERO_HOSTS } from '@mirror/core';
import { allowedAt } from './apps.ts';
import type { Message } from './messages.ts';

/**
 * The small scripts that read which business an accounting page is for. They are registered with
 * the browser only for sites the person has allowed. Listed in the manifest instead, they would
 * run from the moment Mirror is installed, and the browser would refuse to take the sites away
 * again.
 */
interface Reader {
  id: ProviderId;
  file: '/content-scripts/xero.js' | '/content-scripts/sage.js' | '/content-scripts/quickbooks.js';
  sites: readonly string[];
}

const sites = (hosts: readonly string[]) => hosts.map((host) => `https://${host}/*`);

export const READERS: readonly Reader[] = [
  { id: 'xero', file: '/content-scripts/xero.js', sites: sites(XERO_HOSTS) },
  { id: 'sage', file: '/content-scripts/sage.js', sites: sites(SAGE_HOSTS) },
  { id: 'quickbooks', file: '/content-scripts/quickbooks.js', sites: sites(QUICKBOOKS_HOSTS) },
];

/**
 * Asks the reader in a tab to report again, and starts one if none answers. The browser starts a
 * reader only when a page loads: not in a page already open when its site was allowed or Mirror
 * was switched on, nor in one brought back with the Back button.
 */
async function askReader(tabId: number, { file }: Reader): Promise<void> {
  const message: Message = { type: 'report-org' };
  const answer: unknown = await browser.tabs.sendMessage(tabId, message).catch(() => null);
  if (answer === true) return;
  // If the browser starts one as well, the newer stops the older. A tab that is closing or showing
  // an error page cannot be read, and need not be.
  await browser.scripting
    .executeScript({ target: { tabId }, files: [file] })
    .catch(() => undefined);
}

/**
 * Checks the page now showing in a tab. On an allowed site its reader reports, and is started if
 * it is not running. Anywhere else a reader still there stops: a page brought back with the Back
 * button was not told when its site was removed.
 */
export async function checkReader(tabId: number, address: string | undefined): Promise<void> {
  if (address && (await allowedAt(address))) {
    const site = `https://${new URL(address).hostname}/*`;
    const reader = READERS.find((r) => r.sites.includes(site));
    if (reader) await askReader(tabId, reader);
    return;
  }
  const message: Message = { type: 'allowed-sites', sites: [] };
  await browser.tabs.sendMessage(tabId, message).catch(() => undefined);
}

/**
 * Makes the readers match what is allowed now: registered for those sites, running in tabs already
 * open on them, and stopped everywhere else. Call it whenever Mirror starts and whenever the person
 * allows or removes a site, one call at a time.
 */
export async function syncReaders(): Promise<void> {
  const registered = new Map(
    (await browser.scripting.getRegisteredContentScripts()).map((s) => [s.id, s.matches ?? []]),
  );
  const allowed: string[] = [];
  for (const { id, file, sites } of READERS) {
    const held = await Promise.all(
      sites.map((site) => browser.permissions.contains({ origins: [site] })),
    );
    const wanted = sites.filter((_, i) => held[i]);
    allowed.push(...wanted);
    const current = registered.get(id);
    if (wanted.length === 0) {
      if (current) await browser.scripting.unregisterContentScripts({ ids: [id] });
      continue;
    }
    const script = { id, matches: wanted, js: [file], runAt: 'document_idle' as const };
    if (!current) await browser.scripting.registerContentScripts([script]);
    else if (current.length !== wanted.length || wanted.some((s) => !current.includes(s))) {
      await browser.scripting.updateContentScripts([script]);
    }
  }
  // Every tab is told, because Mirror cannot see which tabs are on a site it is not allowed on.
  const message: Message = { type: 'allowed-sites', sites: allowed };
  for (const tab of await browser.tabs.query({})) {
    if (tab.id !== undefined) browser.tabs.sendMessage(tab.id, message).catch(() => undefined);
  }
  if (allowed.length === 0) return;
  for (const tab of await browser.tabs.query({ url: allowed })) {
    if (tab.id !== undefined) checkReader(tab.id, tab.url).catch(() => undefined);
  }
}

/**
 * Since when a page has been for the business it shows. A page takes a moment to load before its
 * reader can say, so the first answer holds from when this page arrived in the tab. A different
 * answer later in the same page holds only from when it was seen: nothing says when it changed.
 */
export function answerClock(now: () => number = Date.now): {
  since: (code: string | null) => number;
  /** The page was brought back with the Back button: another was open in the tab until now. */
  shownAgain: () => void;
} {
  const [arrival] = performance.getEntriesByType('navigation') as (PerformanceNavigationTiming & {
    activationStart?: number;
  })[];
  let since =
    performance.timeOrigin + Math.max(arrival?.responseStart ?? 0, arrival?.activationStart ?? 0);
  let last: string | null = null;
  return {
    since: (code) => {
      if (code !== null) {
        if (last !== null && code !== last) since = now();
        last = code;
      }
      return since;
    },
    shownAgain: () => {
      since = now();
    },
  };
}

/** How long after a page has loaded the browser may still be starting its reader. */
const START_MS = 2_000;

/** Whether this reader started as the page loaded, not in a page that was already open. */
export function startedWithPage(now = performance.now()): boolean {
  const [page] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return page !== undefined && (page.loadEventEnd === 0 || now - page.loadEventEnd < START_MS);
}

/** Whether a reader should stop: the message lists what is allowed, and this page is not on it. */
export function mustStop(message: unknown, host: string): boolean {
  const m = message as Partial<Extract<Message, { type: 'allowed-sites' }>> | null;
  return m?.type === 'allowed-sites' && !m.sites?.includes(`https://${host}/*`);
}
