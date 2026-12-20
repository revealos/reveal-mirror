import { SAGE_HOSTS, sageBusinessIdFromHref } from '@mirror/core';

/**
 * Runs only on Sage pages the user has allowed. Sage never shows the business name, and some
 * addresses leave out the business id, so this reads the id from the first Sage link that carries
 * one (`?bid=`) and sends only that id; the background worker hashes it before storing anything.
 * It reads nothing else on the page.
 */
export default defineContentScript({
  matches: SAGE_HOSTS.map((host) => `https://${host}/*`),
  runAt: 'document_idle',
  main(ctx) {
    let lastSent: string | null | undefined;

    const read = (): string | null => {
      for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href*="bid="]')) {
        const id = sageBusinessIdFromHref(link.getAttribute('href') ?? '');
        if (id) return id;
      }
      return null;
    };

    const report = (force = false) => {
      const code = read();
      if (!force && code === lastSent) return;
      lastSent = code;
      browser.runtime.sendMessage({ type: 'page-org', provider: 'sage', code }).catch(() => {
        // The background worker may be restarting; the next check reports again.
        lastSent = undefined;
      });
    };

    report();
    // Sage changes some pages without reloading, so check again every few seconds while open.
    ctx.setInterval(() => report(), 3000);
    browser.runtime.onMessage.addListener((message: unknown) => {
      if ((message as { type?: string } | null)?.type === 'report-org') report(true);
    });
  },
});
