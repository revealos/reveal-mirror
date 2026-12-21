import { type ProviderId, QUICKBOOKS_HOSTS, SAGE_HOSTS, XERO_HOSTS } from '@mirror/core';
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
 * Makes the registered readers match what is allowed now. Call it whenever Mirror starts and
 * whenever the person allows or removes a site, one call at a time. A site allowed since the last
 * call is also read in tabs already open, and readers in tabs on a site no longer allowed stop.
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
    const added = wanted.filter((site) => !current?.includes(site));
    if (current && added.length === 0 && current.length === wanted.length) continue;
    if (current) {
      await browser.scripting.updateContentScripts([{ id, matches: wanted }]);
    } else {
      await browser.scripting.registerContentScripts([
        { id, matches: wanted, js: [file], runAt: 'document_idle' },
      ]);
    }
    if (added.length === 0) continue;
    for (const tab of await browser.tabs.query({ url: added })) {
      if (tab.id === undefined) continue;
      // A tab that is closing or showing an error page cannot be read, and need not be.
      browser.scripting
        .executeScript({ target: { tabId: tab.id }, files: [file] })
        .catch(() => undefined);
    }
  }
  // Every tab is told, because Mirror cannot see which tabs are on a site it is not allowed on.
  const message: Message = { type: 'allowed-sites', sites: allowed };
  for (const tab of await browser.tabs.query({})) {
    if (tab.id !== undefined) browser.tabs.sendMessage(tab.id, message).catch(() => undefined);
  }
}

/** Whether a reader should stop: the message lists what is allowed, and this page is not on it. */
export function mustStop(message: unknown, host: string): boolean {
  const m = message as Partial<Extract<Message, { type: 'allowed-sites' }>> | null;
  return m?.type === 'allowed-sites' && !m.sites?.includes(`https://${host}/*`);
}
