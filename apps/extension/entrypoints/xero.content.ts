import {
  classifyXero,
  matchPageMap,
  shapeSignature,
  shapeTokens,
  xeroCodeFromNavHref,
} from '@mirror/core';
import { PAGE_MAPS } from '../lib/page-maps.ts';
import { answerClock, mustStop } from '../lib/readers.ts';

/**
 * Runs only on Xero pages the user has allowed: lib/readers.ts registers it for those sites, and
 * the manifest does not list it. It reads the address of the first Xero navigation link, which
 * contains the organisation's short code; the background worker hashes the code before storing
 * anything. When the page address does not say which task the page is for, it also compares the
 * page's layout (element types and layout class names, never text) with the known pages shipped in
 * Mirror, and reports only the matching task.
 */
export default defineContentScript({
  registration: 'runtime',
  main(ctx) {
    let lastSent: string | null | undefined;
    let lastPage = '';
    const clock = answerClock();

    const read = (): string | null => {
      const link = document.querySelector<HTMLAnchorElement>(
        'a[href*="/app/!"], a[href*="/app/%21"]',
      );
      return link ? xeroCodeFromNavHref(link.getAttribute('href') ?? '') : null;
    };

    const report = (force = false) => {
      const code = read();
      const since = clock.since(code);
      // The worker forgets the answer whenever the address changes, so each page is answered for.
      if (!force && code === lastSent && location.href === lastPage) return;
      lastSent = code;
      lastPage = location.href;
      browser.runtime.sendMessage({ type: 'page-org', provider: 'xero', code, since }).catch(() => {
        // The background worker may be restarting; the next check reports again.
        lastSent = undefined;
      });
    };

    let lastTaskPage = '';
    let lastTask: string | null | undefined;
    const reportTask = () => {
      if (location.href === lastTaskPage) return;
      lastTaskPage = location.href;
      const page = classifyXero({
        host: location.host,
        pathname: location.pathname,
        search: location.search,
      });
      const task =
        page && page.workflow === 'other' && PAGE_MAPS.length > 0
          ? matchPageMap(shapeSignature(shapeTokens(document.body)), 'xero', PAGE_MAPS)
          : null;
      if (task === null && lastTask === null) return;
      lastTask = task;
      browser.runtime.sendMessage({ type: 'page-task', task }).catch(() => {
        lastTask = undefined;
      });
    };

    report();
    reportTask();
    // Xero changes pages without reloading, so check again every few seconds while open.
    ctx.setInterval(() => {
      report();
      reportTask();
    }, 3000);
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
