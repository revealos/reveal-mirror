import { XERO_HOSTS, xeroCodeFromNavHref } from '@mirror/core';

/**
 * Runs only on Xero pages the user has enabled. It reads one thing: the address of the first
 * Xero navigation link, which contains the organisation's short code. Nothing else on the page
 * is read. The code is passed to the background worker, which hashes it before storing anything.
 */
export default defineContentScript({
  matches: XERO_HOSTS.map((host) => `https://${host}/*`),
  runAt: 'document_idle',
  main(ctx) {
    let lastSent: string | null | undefined;

    const read = (): string | null => {
      const link = document.querySelector<HTMLAnchorElement>('a[href*="/app/!"]');
      return link ? xeroCodeFromNavHref(link.getAttribute('href') ?? '') : null;
    };

    const report = (force = false) => {
      const code = read();
      if (!force && code === lastSent) return;
      lastSent = code;
      browser.runtime.sendMessage({ type: 'xero-org', code }).catch(() => {
        // The background worker may be restarting; the next check reports again.
        lastSent = undefined;
      });
    };

    report();
    // Xero changes pages without reloading, so check again every few seconds while open.
    ctx.setInterval(() => report(), 3000);
    browser.runtime.onMessage.addListener((message: unknown) => {
      if ((message as { type?: string } | null)?.type === 'report-org') report(true);
    });
  },
});
