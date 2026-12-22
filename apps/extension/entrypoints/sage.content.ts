import { sageBusinessIdFromHrefs } from '@mirror/core';
import { answerClock, mustStop } from '../lib/readers.ts';

/**
 * Runs only on Sage pages the user has allowed: lib/readers.ts registers it for those sites, and
 * the manifest does not list it. Sage never shows the business name, and some addresses leave out
 * the business id, so this reads the id that more of the page's Sage links carry than any other
 * (`?bid=`) and sends only that id and since when the page has shown it; the background worker
 * hashes the id before storing anything. It reads nothing else on the page.
 */
export default defineContentScript({
  registration: 'runtime',
  main(ctx) {
    let lastSent: string | null | undefined;
    let lastPage = '';
    const clock = answerClock();

    const read = (): string | null =>
      sageBusinessIdFromHrefs(
        [...document.querySelectorAll<HTMLAnchorElement>('a[href*="bid="]')].map(
          (link) => link.getAttribute('href') ?? '',
        ),
      );

    const report = (force = false) => {
      const code = read();
      const since = clock.since(code);
      // The worker forgets the answer whenever the address changes, so each page is answered for.
      if (!force && code === lastSent && location.href === lastPage) return;
      lastSent = code;
      lastPage = location.href;
      browser.runtime.sendMessage({ type: 'page-org', provider: 'sage', code, since }).catch(() => {
        // The background worker may be restarting; the next check reports again.
        lastSent = undefined;
      });
    };

    report();
    // Sage changes some pages without reloading, so check again every few seconds while open.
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
