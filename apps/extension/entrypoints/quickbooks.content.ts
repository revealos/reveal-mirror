import { QUICKBOOKS_HOSTS, quickBooksCompanyFromCookies } from '@mirror/core';

/**
 * Runs only on QuickBooks pages the user has allowed. QuickBooks addresses never say which company
 * is open, but QuickBooks keeps the open company's number in one value of its own,
 * `qbo.currentcompanyid`. This reads that one value and sends only the number; the background
 * worker hashes it before storing anything. No other value is kept, and nothing on the page is read.
 */
export default defineContentScript({
  matches: QUICKBOOKS_HOSTS.map((host) => `https://${host}/*`),
  runAt: 'document_idle',
  main(ctx) {
    let lastSent: string | null | undefined;

    const report = (force = false) => {
      const code = quickBooksCompanyFromCookies(document.cookie);
      if (!force && code === lastSent) return;
      lastSent = code;
      browser.runtime.sendMessage({ type: 'page-org', provider: 'quickbooks', code }).catch(() => {
        // The background worker may be restarting; the next check reports again.
        lastSent = undefined;
      });
    };

    report();
    // Switching company in QuickBooks does not always reload the page, so check every few seconds.
    ctx.setInterval(() => report(), 3000);
    browser.runtime.onMessage.addListener((message: unknown) => {
      if ((message as { type?: string } | null)?.type === 'report-org') report(true);
    });
  },
});
