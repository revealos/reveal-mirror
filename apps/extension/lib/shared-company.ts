import type { Observation } from '@mirror/core';

/**
 * QuickBooks keeps the company open in one value that every tab of the browser shares, so a page can
 * read a company that was opened in another tab. What a page reads as it loads is its own, unless
 * another tab opened a page while it loaded and the company was not open before. After that, a change
 * is this tab's only when no other tab could have made it. What may be another tab's is nobody's.
 */

/** What a page says about the company it read: when another tab could have set it. */
export interface Reading {
  /** When the page arrived in its tab. Tells one page from the next. */
  arrived: number;
  /** Since when another tab could have set what the page reads. */
  shared: number;
  /**
   * Until when: the page read it at this moment, as it loaded, and it has not changed since. Absent
   * where Mirror came to the page later or the value changed, as any tab open could have set it.
   */
  loaded?: number;
}

/** What is noted about a tab that has shown QuickBooks, until the browser closes. */
export interface CompanyTab {
  /** The company its page was found to be for. A hashed key, or null when it is not known. */
  key: string | null;
  /** The page `key` is about: when it arrived. Absent until a page has been read. */
  page?: number;
  /** The reading that gave `key`: since when another tab could have set it. */
  shared?: number;
  /** When its latest page opened. Not the same as `page` until that page has been read. */
  arrived?: number;
  /**
   * The tabs that alone leave `key` unknown, while it is not known whether they opened a page or
   * only changed address. Absent once one of them has opened a page, or where another tab had.
   */
  unread?: string[];
  /** When it was closed, left QuickBooks or was put to sleep. Absent while QuickBooks is open. */
  left?: number;
}
export type CompanyTabs = Record<string, CompanyTab>;

/** In place of a tab: anything may have been opened and closed in a pause, and none of it is noted. */
const PAUSE = 'pause';

/** For a page's reader: when another tab could have set each value the page reads. */
export function companyReadings(
  asItLoaded: boolean,
  arrived: number,
  now: () => number = Date.now,
): (code: string | null) => Reading {
  let last: string | null | undefined;
  let seen = arrived;
  let reading: Reading = { arrived, shared: arrived };
  return (code) => {
    const at = now();
    if (last === undefined) {
      if (asItLoaded) reading = { arrived, shared: arrived, loaded: at };
    } else if (code !== last) reading = { arrived, shared: seen };
    last = code;
    seen = at;
    return reading;
  };
}

/** The reading in a message from a page, or null when it does not hold one. */
export function readingIn(message: unknown): Reading | null {
  const { arrived, shared, loaded } = (message ?? {}) as Partial<Reading>;
  if (!Number.isFinite(arrived) || !Number.isFinite(shared)) return null;
  const reading = { arrived: arrived as number, shared: shared as number };
  return Number.isFinite(loaded) ? { ...reading, loaded: loaded as number } : reading;
}

/** Whether another tab, as noted, could have set what a page read. */
function couldHaveSet(tab: CompanyTab, { shared, loaded }: Reading): boolean {
  if (loaded === undefined) return tab.left !== undefined && tab.left >= shared;
  const asItLoaded = (ts?: number) => ts !== undefined && ts >= shared && ts <= loaded;
  // A tab that was only open, or was closed after its page had been read, opened nothing then.
  return asItLoaded(tab.arrived) || (tab.arrived !== tab.page && asItLoaded(tab.left));
}

/** The other tabs, as noted, that could have set what a tab's page read. */
const suspects = (tabs: CompanyTabs, tabId: number, reading: Reading) =>
  Object.entries(tabs).filter(([id, tab]) => id !== String(tabId) && couldHaveSet(tab, reading));

/**
 * Whether the company a page read as it loaded was open already, by the last page read before it
 * arrived. Several pages of one client are often opened at once, and none of them changes it.
 */
function openAlready(tabs: CompanyTabs, key: string, { arrived, loaded }: Reading): boolean {
  if (loaded === undefined) return false;
  let last: CompanyTab | undefined;
  let at = Number.NEGATIVE_INFINITY;
  for (const tab of Object.values(tabs)) {
    // After a pause, or with a page still to be read, what came before says nothing.
    const ts = tab.page === undefined ? tab.left : Math.max(tab.page, tab.shared ?? tab.page);
    if (ts === undefined || ts >= arrived || ts < at) continue;
    last = tab;
    at = ts;
  }
  return last?.key === key;
}

/**
 * The company a tab is for, given the one its page reads, or null when that may be another tab's.
 * `otherOpen` says whether another QuickBooks tab is open now.
 */
export function companyOf(
  tabs: CompanyTabs,
  tabId: number,
  key: string,
  reading: Reading,
  otherOpen: boolean,
): string | null {
  const own = tabs[tabId];
  if (own?.page === reading.arrived) {
    // Once it cannot be known whose a reading is, it stays so, whatever is closed later.
    if (own.key === null && own.shared === reading.shared) return null;
    if (own.key === key && reading.loaded === undefined) return key;
  }
  const another = otherOpen && reading.loaded === undefined;
  if (another) return null;
  return suspects(tabs, tabId, reading).length === 0 || openAlready(tabs, key, reading)
    ? key
    : null;
}

/**
 * Notes what a tab's page was found to be for. Without `key`, the page showed no company: what it
 * was found to be before that still holds. Where the tab turns out to be on the page it was on
 * already, tabs left unknown only because of it are to be worked out again when next read.
 */
export function readPage(
  tabs: CompanyTabs,
  tabId: number,
  reading: Reading,
  key?: string | null,
): CompanyTabs {
  const { arrived, shared } = reading;
  const before = tabs[tabId];
  const samePage = before?.page === arrived;
  const stillUnknown = key === null && before?.key === null && before.shared === shared;
  let tab: CompanyTab = { key: key ?? null };
  if (samePage && (key === undefined || stillUnknown)) tab = before;
  else if (key !== undefined) {
    const others =
      key === null && reading.loaded !== undefined ? suspects(tabs, tabId, reading) : [];
    const unread = others.filter(([, t]) => t.arrived !== t.page).map(([id]) => id);
    const wait = unread.length > 0 && unread.length === others.length;
    tab = { key, shared, ...(wait ? { unread } : {}) };
  }
  const { left: _, ...noted } = tab;
  const next = { ...tabs, [tabId]: { ...noted, page: arrived, arrived } };
  return before?.arrived === arrived ? next : nowRead(next, String(tabId), !samePage);
}

/**
 * Once it is known whether a tab opened a page: if it did, what it left unknown stays so. If not,
 * those that waited only for it are to be worked out again.
 */
function nowRead(tabs: CompanyTabs, by: string, opened: boolean): CompanyTabs {
  return Object.fromEntries(
    Object.entries(tabs).map(([id, tab]) => {
      if (!tab.unread?.includes(by)) return [id, tab];
      const { unread, shared, ...rest } = tab;
      if (opened) return [id, { ...rest, shared }];
      const others = unread.filter((other) => other !== by);
      return [id, others.length > 0 ? { ...rest, shared, unread: others } : rest];
    }),
  );
}

/**
 * Notes that a tab opened a QuickBooks page, or may have: the browser says the same when only the
 * address changes. The page's own reading then puts back when it arrived.
 */
export function openedPage(tabs: CompanyTabs, tabId: number, now: number): CompanyTabs {
  const { left: _, ...tab } = tabs[tabId] ?? { key: null };
  return { ...tabs, [tabId]: { ...tab, arrived: now } };
}

/** Notes that a tab was closed or left QuickBooks. One that had left already is not changed. */
export function leftPage(tabs: CompanyTabs, tabId: number, now: number): CompanyTabs {
  const tab = tabs[tabId];
  return tab && tab.left === undefined ? { ...tabs, [tabId]: { ...tab, left: now } } : tabs;
}

/** Notes that the browser put a QuickBooks tab to sleep: until it is opened again, it is as closed. */
export function sleptPage(tabs: CompanyTabs, tabId: number, now: number): CompanyTabs {
  return leftPage(tabs[tabId] ? tabs : openedPage(tabs, tabId, now), tabId, now);
}

/** Carries what is noted about a tab to the number the browser now gives it. */
export function renumbered(tabs: CompanyTabs, from: number, to: number, now: number): CompanyTabs {
  const { [from]: tab, ...rest } = tabs;
  if (!tab) return tabs;
  return tabs[to] ? leftPage(tabs, from, now) : { ...rest, [to]: tab };
}

/** Whether an open QuickBooks tab could be changing the company, as one asleep cannot. */
export function running(
  tabs: CompanyTabs,
  tab: { id?: number | undefined; discarded?: boolean | undefined; status?: string | undefined },
): boolean {
  if (!tab.discarded && tab.status !== 'unloaded') return true;
  // One with nothing noted has not been opened since the browser started.
  const noted = tabs[tab.id ?? -1];
  return noted !== undefined && noted.left === undefined;
}

/**
 * Notes the end of a pause. Nothing was noted during it, so any tab may have changed the company
 * until now. The tabs still open say so when they are next read.
 */
export function afterPause(tabs: CompanyTabs, now: number): CompanyTabs {
  const all = Object.entries(tabs).map(([id, tab]) => [id, { ...tab, left: tab.left ?? now }]);
  return { ...Object.fromEntries(all), [PAUSE]: { key: null, left: now } };
}

/** What is left once everything is deleted: when tabs opened and left, and no company. */
export function withoutCompanies(tabs: CompanyTabs): CompanyTabs {
  return Object.fromEntries(
    Object.entries(tabs).map(([id, tab]) => {
      const { shared: _, ...times } = tab;
      return [id, tab.key === null ? tab : { ...times, key: null }];
    }),
  );
}

/**
 * Fills in what is noted from Mirror's own log since a page arrived, for a page Mirror has nothing
 * noted about. The browser forgets the notes when it updates Mirror, and the pages stay open.
 */
export function fromLog(
  tabs: CompanyTabs,
  tabId: number,
  { arrived }: Reading,
  log: readonly Observation[],
): CompanyTabs {
  const found: CompanyTabs = {};
  let own: string | null = null;
  let measured = false;
  for (const o of log) {
    if (o.ts < arrived) continue;
    if (o.kind === 'context' && o.provider === 'quickbooks') {
      measured = true;
      // It is noted without a client whenever Mirror starts, until the page has been read again.
      if (o.tabId === tabId) own = o.orgKey ?? own;
      else found[o.tabId] = { key: null, arrived: o.ts, left: o.ts };
    } else if (o.kind === 'lifecycle' && o.event === 'resume' && measured) {
      found[PAUSE] = { key: null, left: o.ts };
    }
  }
  return {
    ...found,
    ...tabs,
    ...(own === null ? {} : { [tabId]: { key: own, page: arrived, arrived } }),
  };
}
