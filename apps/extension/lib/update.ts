/**
 * Getting the newest version. The browser looks for one every few hours, fetches it and puts it in
 * place once Mirror is at rest. An open Mirror page, or a browser that keeps waking Mirror, can hold
 * that up for days, so Mirror says when one is waiting and can finish it itself.
 */

/** Session storage: the version that is waiting. The browser clears it when Mirror starts again. */
export const UPDATE_READY = 'updateReady';
/** Local storage: the pages to open again after an update. */
const REOPEN = 'reopenAfterUpdate';
/** Mirror is back in seconds. After longer than this, the pages are no longer expected. */
const REOPEN_MS = 2 * 60_000;

/** A page of Mirror's, by its path and the week or month it is showing. */
const PAGE = /^\/[a-z]+\.html(?:\?[\w=&-]{0,60})?$/;

/** The version waiting to be put in place, or null. */
export async function updateReady(): Promise<string | null> {
  const version = (await browser.storage.session.get(UPDATE_READY))[UPDATE_READY];
  return typeof version === 'string' && version !== browser.runtime.getManifest().version
    ? version
    : null;
}

export const noteUpdate = (version: string): Promise<void> =>
  browser.storage.session.set({ [UPDATE_READY]: version });

/** Mirror's pages that are open in tabs. */
async function openPages(): Promise<string[]> {
  const root = browser.runtime.getURL('/');
  const open = await browser.runtime.getContexts({ contextTypes: ['TAB'] });
  return open.flatMap(({ documentUrl }) => {
    const page = documentUrl?.startsWith(root) ? documentUrl.slice(root.length - 1) : '';
    return PAGE.test(page.split('#')[0] ?? '') ? [page.split('#')[0] as string] : [];
  });
}

/**
 * Starts Mirror again on the version that is waiting. Its own pages close with the old one, so those
 * that were open are opened again afterwards, with the one it was asked for on in front.
 */
export async function updateNow(from: string | null, now: number): Promise<boolean> {
  if (!(await updateReady())) return false;
  const pages = await openPages().catch(() => []);
  if (pages.length > 0) {
    const front = from === null ? -1 : pages.findIndex((p) => from.split('#')[0]?.endsWith(p));
    await browser.storage.local.set({ [REOPEN]: { pages, front, at: now } });
  }
  browser.runtime.reload();
  return true;
}

/** Opens the pages that an update closed, once Mirror is back. */
export async function reopenPages(now: number): Promise<void> {
  const kept = (await browser.storage.local.get(REOPEN))[REOPEN] as
    | { pages: string[]; front: number; at: number }
    | undefined;
  if (!kept) return;
  await browser.storage.local.remove(REOPEN);
  if (now - kept.at >= REOPEN_MS) return;
  for (const [i, page] of kept.pages.entries())
    if (PAGE.test(page))
      await browser.tabs.create({
        url: browser.runtime.getURL(page as '/'),
        active: i === kept.front,
      });
}

/**
 * Puts a waiting version in place while nobody is there to notice: the person has been away for
 * long enough that no time is being counted, and none of Mirror's pages is open.
 */
export async function updateWhileAway(awaySeconds: number, now: number): Promise<boolean> {
  if (!(await updateReady())) return false;
  if ((await browser.idle.queryState(awaySeconds)) === 'active') return false;
  const open = await browser.runtime.getContexts({ contextTypes: ['TAB', 'POPUP'] });
  return open.length === 0 && updateNow(null, now);
}

export type UpdateCheck = 'newest' | 'found' | 'later' | 'failed';

/** Asks the browser to look for a new version now. The browser does the asking, not Mirror. */
export async function checkForUpdate(): Promise<UpdateCheck> {
  try {
    const answer: unknown = await browser.runtime.requestUpdateCheck();
    const status =
      typeof answer === 'string' ? answer : (answer as { status?: string } | undefined)?.status;
    if (status === 'update_available') return 'found';
    if (status === 'throttled') return 'later';
    return status === 'no_update' ? 'newest' : 'failed';
  } catch {
    return 'failed';
  }
}
