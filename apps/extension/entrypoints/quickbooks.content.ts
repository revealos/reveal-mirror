import { quickBooksCompanyFromCookies } from '@mirror/core';
import { answerClock, mustStop, startedWithPage } from '../lib/readers.ts';
import { companyReadings } from '../lib/shared-company.ts';

/**
 * Runs only on QuickBooks pages the user has allowed: lib/readers.ts registers it for those sites,
 * and the manifest does not list it. QuickBooks addresses never say which company is open, but
 * QuickBooks keeps the open company's number in one value of its own, `qbo.currentcompanyid`, a
 * cookie. The browser gives a script the page's readable cookies in one piece; this picks out that
 * one, drops the rest and sends only the number, since when the page has shown it, and when the page
 * arrived and another tab could have set it. The background worker hashes the number before storing
 * anything. Nothing on the page is read.
 */
export default defineContentScript({
  registration: 'runtime',
  main(ctx) {
    let lastSent: string | null | undefined;
    let lastPage = '';
    const clock = answerClock();
    const readingOf = companyReadings(startedWithPage(), clock.since(null));

    const report = (force = false) => {
      const code = quickBooksCompanyFromCookies(document.cookie);
      const since = clock.since(code);
      const reading = readingOf(code);
      // The worker forgets the answer whenever the address changes, so each page is answered for.
      if (!force && code === lastSent && location.href === lastPage) return;
      lastSent = code;
      lastPage = location.href;
      browser.runtime
        .sendMessage({ type: 'page-org', provider: 'quickbooks', code, since, ...reading })
        .catch(() => {
          // The background worker may be restarting; the next check reports again.
          lastSent = undefined;
        });
    };

    report();
    // Switching company in QuickBooks does not always reload the page, so check every few seconds.
    ctx.setInterval(() => report(), 3000);
    const listen = (message: unknown, _: unknown, answer: (running: boolean) => void) => {
      if (mustStop(message, location.host)) ctx.notifyInvalidated();
      else if ((message as { type?: string } | null)?.type === 'report-org') {
        answer(true);
        report(true);
      }
    };
    browser.runtime.onMessage.addListener(listen);
    ctx.addEventListener(window, 'pageshow', (event) => {
      if (event.persisted) clock.shownAgain();
    });
    ctx.onInvalidated(() => browser.runtime?.onMessage.removeListener(listen));
  },
});
