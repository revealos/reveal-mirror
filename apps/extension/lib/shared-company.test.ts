import 'fake-indexeddb/auto';
import type { Observation } from '@mirror/core';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deviceKey, observationsBetween, openMirrorDB } from './db.ts';
import { orgKey } from './hash.ts';
import {
  afterPause,
  type CompanyTabs,
  companyOf,
  companyReadings,
  fromLog,
  leftPage,
  openedPage,
  type Reading,
  readingIn,
  readPage,
  renumbered,
  running,
  sleptPage,
  withoutCompanies,
} from './shared-company.ts';

const [A, B] = ['quickbooks.a', 'quickbooks.b'];

/** What a page that arrived then read as it loaded. */
const loading = (arrived: number, loaded: number): Reading => ({
  arrived,
  shared: arrived,
  loaded,
});
/** What a page read later: the value it had before was last seen at `shared`. */
const later = (arrived: number, shared: number): Reading => ({ arrived, shared });

describe('when another tab could have set the company a page reads', () => {
  it('is while the page loaded, for what it read then', () => {
    let now = 2_000;
    const read = companyReadings(true, 1_000, () => now);
    expect(read('1')).toEqual(loading(1_000, 2_000));
    now = 5_000;
    expect(read('1')).toEqual(loading(1_000, 2_000));
  });

  it('is since the one before was last seen, once it changes', () => {
    let now = 2_000;
    const read = companyReadings(true, 1_000, () => now);
    read('1');
    now = 5_000;
    read('1');
    now = 8_000;
    expect(read('2')).toEqual(later(1_000, 5_000));
    now = 11_000;
    expect(read('2')).toEqual(later(1_000, 5_000));
    // Set back again, by whichever tab.
    expect(read('1')).toEqual(later(1_000, 11_000));
  });

  it('is since the page arrived, where Mirror came to it later', () => {
    const read = companyReadings(false, 1_000, () => 9_000);
    expect([read('1'), read('1')]).toEqual([later(1_000, 1_000), later(1_000, 1_000)]);
  });

  it('is taken from a message only when it is all there', () => {
    expect(readingIn({ type: 'page-org', ...loading(1, 2) })).toEqual(loading(1, 2));
    expect(readingIn({ ...later(1, 2), loaded: 'x' })).toEqual(later(1, 2));
    expect([readingIn({ arrived: 1 }), readingIn({ shared: 1 }), readingIn(null)]).toEqual([
      null,
      null,
      null,
    ]);
  });
});

describe('the company a QuickBooks tab is for', () => {
  /** The first tab, open on a page that arrived at 1,000 and was read at 2,000. */
  const first = readPage({}, 1, loading(1_000, 2_000), A);

  it('is what the only tab read, as it loaded or later', () => {
    expect(companyOf(openedPage({}, 1, 1_050), 1, A, loading(1_000, 2_000), false)).toBe(A);
    expect(companyOf(first, 1, A, loading(1_000, 2_000), false)).toBe(A);
    expect(companyOf(first, 1, B, later(1_000, 5_000), false)).toBe(B);
    expect(companyOf({}, 1, B, later(1_000, 1_000), false)).toBe(B);
  });

  it('is its own in a second tab opened later, and not known in the first', () => {
    const opened = openedPage(first, 2, 5_000);
    expect(companyOf(opened, 2, B, loading(4_990, 7_000), true)).toBe(B);
    const both = readPage(opened, 2, loading(4_990, 7_000), B);
    expect(companyOf(both, 1, B, later(1_000, 5_000), true)).toBeNull();
    const unknown = readPage(both, 1, later(1_000, 5_000), null);
    // It stays so on its next pages, though the other tab has been closed.
    const closed = leftPage(unknown, 2, 8_000);
    expect(companyOf(closed, 1, B, later(1_000, 5_000), false)).toBeNull();
    // A page loaded afresh is for the company it loaded.
    expect(companyOf(openedPage(closed, 1, 9_000), 1, B, loading(9_000, 9_500), false)).toBe(B);
    // The second tab keeps its own, whatever the first does after it has loaded.
    expect(companyOf(openedPage(both, 1, 8_000), 2, B, loading(4_990, 7_000), true)).toBe(B);
  });

  it('is not known in a tab that was still loading when another opened a page', () => {
    // The second page has set the company by the time the first is read.
    const both = openedPage(openedPage({}, 1, 1_010), 2, 2_010);
    expect(companyOf(both, 1, B, loading(1_000, 3_000), true)).toBeNull();
    const read = readPage(both, 1, loading(1_000, 3_000), null);
    expect(companyOf(read, 2, B, loading(2_000, 4_000), true)).toBe(B);
    // Nor later, when both have been read and the second has moved on or been closed.
    const settled = openedPage(readPage(read, 2, loading(2_000, 4_000), B), 2, 9_000);
    expect(companyOf(settled, 1, B, loading(1_000, 3_000), true)).toBeNull();
  });

  it('is the one open already, where several pages of it are opened at once', () => {
    const one: CompanyTabs = { 1: { key: B, page: 500, shared: 500, arrived: 500 } };
    const three = openedPage(openedPage(openedPage(one, 2, 1_010), 3, 1_210), 4, 1_410);
    expect(companyOf(three, 2, B, loading(1_000, 3_000), true)).toBe(B);
    // Not where another was open before, or where a pause came between.
    const other: CompanyTabs = { ...three, 1: { key: A, page: 500, shared: 500, arrived: 500 } };
    expect(companyOf(other, 2, B, loading(1_000, 3_000), true)).toBeNull();
    const paused = openedPage(openedPage(afterPause(one, 900), 2, 1_010), 3, 1_210);
    expect(companyOf(paused, 2, B, loading(1_000, 3_000), true)).toBeNull();
  });

  it('is put right when the browser was late to say that the other page had opened', () => {
    const early = readPage({}, 1, loading(1_000, 3_000), B);
    const both = readPage(openedPage(early, 2, 3_100), 2, loading(2_900, 4_000), B);
    expect(companyOf(both, 1, B, loading(1_000, 3_000), true)).toBeNull();
  });

  it('is not taken from a tab closed before its page was read', () => {
    const closed = leftPage(openedPage(first, 2, 6_000), 2, 7_000);
    expect(companyOf(closed, 1, B, later(1_000, 5_000), false)).toBeNull();
    // Nor when that was the second page it opened.
    const two = openedPage(readPage(first, 2, loading(3_000, 4_000), A), 2, 5_000);
    expect(companyOf(leftPage(two, 2, 9_000), 1, B, later(1_000, 7_000), false)).toBeNull();
    // Closed while this one loaded, after its own page had begun to.
    expect(companyOf(leftPage(two, 2, 9_000), 1, B, loading(8_000, 10_000), false)).toBeNull();
  });

  it('is not affected by a tab closed after it was read, or gone from QuickBooks', () => {
    const second = readPage(first, 2, loading(3_000, 4_000), B);
    // Closing the tab a link was opened from does not cost the new tab its client.
    expect(companyOf(leftPage(second, 1, 3_500), 2, B, loading(3_000, 4_000), false)).toBe(B);
    // One that went elsewhere browses on: only when it left QuickBooks counts.
    const gone = leftPage(leftPage(second, 2, 5_000), 2, 9_000);
    expect(gone[2]?.left).toBe(5_000);
    expect(companyOf(gone, 1, B, later(1_000, 8_000), false)).toBe(B);
  });

  it('is not the one of the page before, though the next reads the same', () => {
    // The tab's new page reads company B, which the second tab may have opened while it loaded.
    const next = openedPage(openedPage(first, 1, 5_000), 2, 6_000);
    expect(companyOf(next, 1, B, loading(5_000, 7_000), true)).toBeNull();
    expect(companyOf(next, 1, A, later(5_000, 5_000), true)).toBeNull();
  });

  it('is kept when only the address changes, or the page showed none for a moment', () => {
    const moved = readPage(openedPage(first, 1, 6_000), 1, loading(1_000, 2_000), A);
    expect(moved).toEqual(first);
    const none = readPage(first, 1, later(1_000, 5_000));
    expect(companyOf(none, 1, A, later(1_000, 6_000), true)).toBe(A);
    // A page that showed none from the start is not one whose company could not be known.
    const signedOut = readPage({}, 1, loading(1_000, 2_000));
    expect(companyOf(signedOut, 1, A, later(1_000, 1_000), false)).toBe(A);
  });

  it('waits for a tab that may only have changed its address', () => {
    const page = loading(5_000, 9_000);
    const busy = openedPage(openedPage(first, 2, 5_010), 1, 8_000);
    expect(companyOf(busy, 2, B, page, true)).toBeNull();
    const waiting = readPage(busy, 2, page, null);
    expect(companyOf(waiting, 2, B, page, true)).toBeNull();
    // The first tab is still on the page it was on, so it opened nothing.
    const same = readPage(waiting, 1, loading(1_000, 2_000), A);
    expect(companyOf(same, 2, B, page, true)).toBe(B);
    // It had opened another page, or two, or was closed before it could be read.
    const other = readPage(waiting, 1, loading(7_990, 9_500), B);
    expect(companyOf(other, 2, B, page, true)).toBeNull();
    const again = readPage(openedPage(waiting, 1, 9_600), 1, loading(9_590, 9_900), B);
    expect(companyOf(again, 2, B, page, true)).toBeNull();
    const onward = readPage(openedPage(again, 1, 9_950), 1, loading(9_590, 9_900), B);
    expect(companyOf(onward, 2, B, page, true)).toBeNull();
    expect(companyOf(leftPage(waiting, 1, 9_600), 2, B, page, false)).toBeNull();
    // A third tab did open one, whatever the first did.
    const third = readPage(readPage(busy, 3, loading(6_000, 7_000), B), 2, page, null);
    const moved = openedPage(readPage(third, 1, loading(1_000, 2_000), A), 3, 12_000);
    expect(companyOf(moved, 2, B, page, true)).toBeNull();
  });

  it('is not known where several were open before Mirror could look', () => {
    expect(companyOf({}, 1, B, later(1_000, 1_000), true)).toBeNull();
  });
});

describe('what is noted about QuickBooks tabs', () => {
  const both = readPage(readPage({}, 1, loading(1_000, 2_000), A), 2, loading(3_000, 4_000), B);

  it('says after a pause that anything may have been opened in it', () => {
    const resumed = afterPause(leftPage(both, 2, 5_000), 9_000);
    expect(resumed).toMatchObject({ 1: { left: 9_000 }, 2: { left: 5_000 } });
    expect(companyOf(resumed, 1, B, later(1_000, 6_000), false)).toBeNull();
    // Not changed in it, loaded in it, and changed since.
    expect(companyOf(resumed, 1, A, loading(1_000, 2_000), false)).toBe(A);
    expect(companyOf(resumed, 1, B, loading(7_000, 8_000), false)).toBe(B);
    expect(companyOf(resumed, 1, B, loading(8_500, 9_500), false)).toBe(B);
    expect(companyOf(resumed, 1, B, later(1_000, 9_500), false)).toBe(B);
    // The first tab loaded B in the pause, and another then opened A.
    expect(companyOf(resumed, 1, A, later(7_000, 8_000), false)).toBeNull();
  });

  it('counts a tab asleep only until it went to sleep', () => {
    const asleep = { id: 2, discarded: true };
    expect(running(both, { id: 2, status: 'complete' })).toBe(true);
    // Not known to have been put to sleep, so it may have been running until now.
    expect(running(both, asleep)).toBe(true);
    // Never opened since the browser started.
    expect(running({}, { id: 2, status: 'unloaded' })).toBe(false);
    const slept = sleptPage(both, 2, 6_000);
    expect(running(slept, asleep)).toBe(false);
    expect(companyOf(slept, 1, B, later(1_000, 5_000), false)).toBeNull();
    expect(companyOf(slept, 1, B, later(1_000, 7_000), false)).toBe(B);
    expect(sleptPage({}, 2, 6_000)[2]).toMatchObject({ key: null, left: 6_000 });
  });

  it('goes with a tab the browser gives another number', () => {
    expect(renumbered(both, 2, 7, 5_000)).toEqual({ 1: both[1], 7: both[2] });
    expect(renumbered(both, 5, 7, 5_000)).toBe(both);
    expect(renumbered(both, 2, 1, 5_000)[2]?.left).toBe(5_000);
  });

  it('holds no company once everything is deleted, but when tabs opened and left', () => {
    const closed = leftPage(readPage(both, 1, later(1_000, 2_500), null), 2, 5_000);
    const kept = withoutCompanies(closed);
    expect(JSON.stringify(kept)).not.toContain('quickbooks');
    expect(companyOf(kept, 1, B, later(1_000, 2_500), false)).toBeNull();
    // A tab whose company was known is worked out afresh.
    expect(companyOf(kept, 2, 'new', loading(3_000, 4_000), false)).toBe('new');
  });

  it('is filled in from the log for a page open since before Mirror was updated', () => {
    const seen = (ts: number, tabId: number, key: string | null): Observation => ({
      kind: 'context',
      ts,
      tabId,
      provider: 'quickbooks',
      orgKey: key,
      workflow: 'sales',
      source: 'page',
    });
    const resume: Observation = { kind: 'lifecycle', ts: 3_000, event: 'resume' };
    const page = later(1_000, 1_000);
    const own = (key: string, log: Observation[], open = false) =>
      companyOf(fromLog({}, 1, page, log), 1, key, page, open);
    // Alone, whether or not Mirror was allowed there before.
    expect([own(B, []), own(B, [resume]), own(B, [seen(900, 2, B)])]).toEqual([B, B, B]);
    // Another tab was measured since, or anything may have been opened in a pause.
    expect(own(B, [seen(1_100, 1, A), seen(2_000, 2, B)])).toBeNull();
    expect(own(B, [seen(1_100, 1, A), resume, seen(3_100, 1, null)])).toBeNull();
    // What the tab was last found to be holds while it still reads that.
    expect(own(A, [seen(1_100, 1, A), seen(2_000, 2, B), resume, seen(3_100, 1, null)])).toBe(A);
    expect(own(B, [seen(1_100, 1, B)], true)).toBe(B);
  });
});

/** Mirror's background worker, with a browser that has only what it asks for here. */
describe('time in QuickBooks tabs', () => {
  type Any = (...args: never[]) => unknown;
  interface FakeTab {
    id: number;
    url: string;
    status: string;
    discarded?: boolean;
  }
  const SITE = 'https://qbo.intuit.com/app/invoices';
  let listeners: Record<string, Any[]>;
  let local: Record<string, unknown>;
  let session: Record<string, unknown>;
  let tabs: Map<number, FakeTab>;
  let readers: Map<number, () => void>;
  let calls: number;
  /** The company QuickBooks last opened, in the value every tab reads. */
  let shared: string;

  const area = (store: () => Record<string, unknown>) => ({
    get: async (key: string) => {
      calls++;
      return structuredClone({ [key]: store()[key] });
    },
    set: async (values: Record<string, unknown>) => {
      Object.assign(store(), structuredClone(values));
    },
    clear: async () => {
      for (const key of Object.keys(store())) delete store()[key];
    },
  });
  const event = (name: string) => ({
    addListener: (listener: Any) => {
      const list = listeners[name] ?? [];
      listeners[name] = [...list, listener];
    },
  });
  const fire = (name: string, ...args: unknown[]) => {
    for (const listener of listeners[name] ?? []) (listener as (...a: unknown[]) => void)(...args);
  };
  const browser = {
    storage: { local: area(() => local), session: area(() => session) },
    tabs: {
      get: async (id: number) => {
        calls++;
        const tab = tabs.get(id);
        if (!tab) throw new Error('no such tab');
        return tab;
      },
      query: async ({ active }: { active?: boolean }) => {
        calls++;
        return active ? [] : [...tabs.values()].filter((t) => t.url.startsWith('https://qbo.'));
      },
      sendMessage: async (id: number, message: { type: string }) => {
        calls++;
        const report = readers.get(id);
        if (!report) throw new Error('no reader');
        if (message.type === 'report-org') report();
        return true;
      },
      onActivated: event('activated'),
      onUpdated: event('updated'),
      onRemoved: event('removed'),
      onReplaced: event('replaced'),
    },
    windows: {
      WINDOW_ID_NONE: -1,
      getLastFocused: async () => ({ focused: true }),
      onFocusChanged: event('focus'),
    },
    idle: { setDetectionInterval: () => {}, onStateChanged: event('idle') },
    alarms: {
      get: async () => undefined,
      create: () => {},
      clear: async () => true,
      onAlarm: event('alarm'),
    },
    permissions: {
      remove: async () => true,
      contains: async ({ origins }: { origins: string[] }) =>
        origins.every((o) => new URL(o).hostname === 'qbo.intuit.com'),
      onAdded: event('added'),
      onRemoved: event('taken'),
    },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      executeScript: async ({ target }: { target: { tabId: number } }) => {
        if (tabs.get(target.tabId)?.discarded) throw new Error('asleep');
        read(target.tabId, false);
      },
    },
    action: { onClicked: event('clicked'), setPopup: async () => {} },
    runtime: {
      id: 'mirror',
      getURL: (path: string) => `chrome-extension://mirror${path}`,
      onInstalled: event('installed'),
      onUpdateAvailable: event('update'),
      onMessage: event('message'),
    },
  };

  const wait = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
  /** Until the worker has nothing left to do. */
  const settle = async () => {
    for (let quiet = 0, before = -1; quiet < 8; before = calls) {
      await new Promise((r) => setTimeout(r, 3));
      quiet = calls === before ? quiet + 1 : 0;
    }
  };
  const updated = (id: number, change: Partial<FakeTab>) => {
    const tab = { id, url: SITE, status: 'complete', ...tabs.get(id), ...change };
    tabs.set(id, tab);
    fire('updated', id, change, tab);
  };
  const arrivals = new Map<number, number>();
  /** Starts the reader in a tab's page. */
  const read = (id: number, asItLoaded: boolean) => {
    const readingOf = companyReadings(asItLoaded, arrivals.get(id) ?? 0);
    const report = () => {
      const url = tabs.get(id)?.url;
      const reading = readingOf(shared);
      const message = { type: 'page-org', provider: 'quickbooks', code: shared, since: 0 };
      fire('message', { ...message, ...reading }, { tab: { id }, url }, () => {});
    };
    readers.set(id, report);
    report();
  };
  /** A page of a company starts to load: QuickBooks sets the company it is for. */
  const load = (id: number, company: string) => {
    readers.delete(id);
    shared = company;
    arrivals.set(id, Date.now());
    updated(id, { url: SITE, status: 'loading', discarded: false });
  };
  const loaded = (id: number) => {
    read(id, true);
    updated(id, { status: 'complete' });
  };
  const open = async (id: number, company: string) => {
    load(id, company);
    wait(2);
    loaded(id);
    await settle();
    wait(10);
  };
  const close = (id: number) => {
    readers.delete(id);
    tabs.delete(id);
    fire('removed', id);
  };
  /** Every reader looks again, as it does every few seconds. */
  const look = async () => {
    for (const report of [...readers.values()]) report();
    await settle();
  };
  const press = async (type: string) => {
    fire('message', { type }, { url: 'chrome-extension://mirror/popup.html' }, () => {});
    await settle();
  };
  const boot = async () => {
    vi.resetModules();
    listeners = {};
    const worker = (await import('../entrypoints/background.ts')).default as unknown as () => void;
    worker();
    await settle();
  };
  /** The company a tab's time goes to now. */
  const client = async (id: number) => {
    const db = await openMirrorDB();
    const log = await observationsBetween(db, 0, Number.MAX_SAFE_INTEGER);
    const last = log.filter((o) => o.kind === 'context' && o.tabId === id).at(-1);
    const key = last?.kind === 'context' ? last.orgKey : null;
    const device = await deviceKey(db);
    db.close();
    for (const code of ['1', '2', '3'])
      if (key === (await orgKey(device, 'quickbooks', code))) return code;
    return key;
  };
  const clients = async () => {
    const db = await openMirrorDB();
    const count = await db.count('clients');
    db.close();
    return count;
  };

  beforeEach(async () => {
    [local, session, tabs, readers] = [{ smartMode: false }, {}, new Map(), new Map()];
    [calls, shared] = [0, ''];
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('browser', browser);
    vi.stubGlobal('defineBackground', (main: unknown) => main);
    vi.stubGlobal('__MIRROR_E2E__', true);
    vi.stubGlobal('__MIRROR_BENCH__', '');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 14, 9) });
    await boot();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('goes to the company of a single tab, and of a second opened later', async () => {
    await open(1, '1');
    expect(await client(1)).toBe('1');
    await open(1, '2');
    expect(await client(1)).toBe('2');
    await open(2, '3');
    expect([await client(1), await client(2)]).toEqual([null, '3']);
    await look();
    expect(await client(2)).toBe('3');
  });

  it('stays with the company when only the address changes', async () => {
    await open(1, '1');
    load(2, '2');
    updated(1, { url: 'https://qbo.intuit.com/app/bills', status: 'complete' });
    await settle();
    wait(2);
    loaded(2);
    await settle();
    expect(await client(2)).toBe('2');
  });

  it('goes to the company of a new tab while the first moves on without a new page', async () => {
    await open(1, '1');
    load(2, '1');
    await settle();
    wait(3);
    // The browser says the same of this as of a new page, until the first tab is next read.
    updated(1, { url: 'https://qbo.intuit.com/app/bills', status: 'loading' });
    await settle();
    wait(0.1);
    loaded(2);
    await settle();
    expect([await client(1), await client(2)]).toEqual(['1', '1']);
    wait(5);
    await look();
    expect([await client(1), await client(2)]).toEqual(['1', '1']);
  });

  it('goes to nobody in the first of two tabs opened together', async () => {
    load(1, '1');
    await settle();
    wait(1);
    load(2, '2');
    await settle();
    wait(1);
    loaded(1);
    await settle();
    wait(1);
    loaded(2);
    await settle();
    expect([await client(1), await client(2)]).toEqual([null, '2']);
    close(2);
    wait(5);
    await look();
    expect(await client(1)).toBeNull();
  });

  it('goes to the client whose pages are opened one after another', async () => {
    await open(1, '1');
    for (const id of [2, 3, 4]) {
      load(id, '1');
      await settle();
      wait(0.2);
    }
    wait(2);
    for (const id of [3, 2, 4]) {
      loaded(id);
      await settle();
      wait(0.1);
    }
    await look();
    expect(await Promise.all([1, 2, 3, 4].map(client))).toEqual(['1', '1', '1', '1']);
  });

  it('is put right when the second of them was heard of late', async () => {
    load(1, '1');
    await settle();
    wait(1);
    shared = '2';
    arrivals.set(2, Date.now());
    wait(0.1);
    loaded(1);
    await settle();
    expect(await client(1)).toBe('2');
    wait(0.1);
    updated(2, { url: SITE, status: 'loading' });
    wait(1);
    loaded(2);
    await settle();
    expect([await client(1), await client(2)]).toEqual([null, '2']);
  });

  it('does not go to a company opened in a tab closed before it was read', async () => {
    await open(1, '1');
    load(2, '2');
    await settle();
    close(2);
    await settle();
    wait(2);
    await look();
    expect(await client(1)).toBeNull();
    // Only a company that time has gone to is a client.
    expect(await clients()).toBe(1);
  });

  it('does not go to a company opened in another tab during a pause', async () => {
    await open(1, '1');
    await press('pause');
    const before = structuredClone(session);
    await open(2, '2');
    close(2);
    await settle();
    updated(3, { url: SITE, discarded: true });
    fire('replaced', 4, 1);
    await settle();
    tabs.delete(3);
    // Nothing is noted about any tab while paused.
    expect(session.companyTabs).toEqual(before.companyTabs);
    wait(60);
    await press('resume');
    expect(await client(1)).toBeNull();
    expect(await clients()).toBe(1);
  });

  it('goes to the company of a tab that loaded while paused, and not to its old one', async () => {
    await open(1, '1');
    await press('pause');
    await open(1, '2');
    await press('resume');
    expect(await client(1)).toBe('2');
    wait(10);
    await press('pause');
    await open(1, '3');
    // Another tab opens the company the first one showed before the pause.
    await open(2, '2');
    await look();
    close(2);
    await press('resume');
    expect(await client(1)).toBeNull();
  });

  it('stays with the company of a single tab through a pause', async () => {
    await open(1, '1');
    await press('pause');
    wait(60);
    await press('resume');
    expect(await client(1)).toBe('1');
  });

  /** The browser updates Mirror: its notes and its readers go, and the pages stay. */
  const update = async () => {
    session = {};
    readers.clear();
    await boot();
    fire('installed', { reason: 'update' });
    await settle();
  };

  it('does not go to another tab after an update', async () => {
    await open(1, '1');
    await open(2, '2');
    close(2);
    await settle();
    expect(await client(1)).toBeNull();
    wait(60);
    await update();
    expect(await client(1)).toBeNull();
  });

  it('stays with each tab whose company still holds after an update', async () => {
    await open(1, '1');
    await update();
    expect(await client(1)).toBe('1');
    await open(2, '2');
    await update();
    expect([await client(1), await client(2)]).toEqual([null, '2']);
  });

  it('does not go to another tab once everything is deleted', async () => {
    await open(1, '1');
    await open(2, '2');
    close(2);
    await settle();
    wait(60);
    await press('delete-all');
    expect(await client(1)).toBeNull();
    await open(1, '3');
    await press('delete-all');
    expect(await client(1)).toBe('3');
  });

  it('goes to the company changed to while the only other tab is asleep', async () => {
    await open(2, '2');
    await open(1, '1');
    updated(2, { status: 'unloaded', discarded: true });
    readers.delete(2);
    // The browser gives the tab another number.
    const asleep = tabs.get(2);
    tabs.delete(2);
    if (asleep) tabs.set(9, { ...asleep, id: 9 });
    fire('replaced', 9, 2);
    await settle();
    wait(5);
    await look();
    wait(5);
    shared = '3';
    await look();
    expect(await client(1)).toBe('3');
  });

  it('is not known when the other was put to sleep under another number, and nothing more', async () => {
    await open(2, '2');
    await open(1, '1');
    shared = '3';
    readers.delete(2);
    tabs.delete(2);
    tabs.set(9, { id: 9, url: SITE, status: 'unloaded', discarded: true });
    fire('replaced', 9, 2);
    await settle();
    wait(5);
    await look();
    expect(await client(1)).toBeNull();
  });

  it('is not known when the other tab may have changed it just before it slept', async () => {
    await open(2, '2');
    await open(1, '1');
    shared = '3';
    updated(2, { status: 'unloaded', discarded: true });
    readers.delete(2);
    await settle();
    wait(5);
    await look();
    expect(await client(1)).toBeNull();
  });
});
