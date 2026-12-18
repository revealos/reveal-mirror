import { XERO_HOSTS } from '@mirror/core';
import { contextObservation, resolvePage } from '../lib/context.ts';
import { deviceKey, ensureClient, type MirrorDB, openMirrorDB, record } from '../lib/db.ts';
import { orgKey } from '../lib/hash.ts';
import type { Message } from '../lib/messages.ts';

/** Seconds without input before the system reports the user as idle. */
const IDLE_SECONDS = 120;
const CHECKPOINT_ALARM = 'checkpoint';
const PAGE_KEYS = 'pageKeys';
const PAUSED = 'paused';

export default defineBackground(() => {
  let dbPromise: Promise<MirrorDB> | null = null;
  const db = () => {
    dbPromise ??= openMirrorDB();
    return dbPromise;
  };

  // Writes are serialised so observations land in the order they happened.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = (work: () => Promise<unknown>) => {
    queue = queue.then(work).catch((error: unknown) => console.error('Mirror:', error));
    return queue;
  };
  const write = (observation: Parameters<typeof record>[1]) =>
    enqueue(async () => record(await db(), observation));

  const hash = async (provider: string, code: string) => {
    const key = await orgKey(await deviceKey(await db()), provider, code);
    await ensureClient(await db(), key, Date.now());
    return key;
  };

  /** Hashed organisation keys reported by pages, per tab. Session storage, so never on disk. */
  const pageKeys = async (): Promise<Record<string, string>> =>
    ((await browser.storage.session.get(PAGE_KEYS))[PAGE_KEYS] as Record<string, string>) ?? {};
  const setPageKey = async (tabId: number, key: string | null) => {
    const keys = await pageKeys();
    if (key) keys[tabId] = key;
    else delete keys[tabId];
    await browser.storage.session.set({ [PAGE_KEYS]: keys });
  };

  const reportTab = async (tabId: number, address?: string) => {
    const ts = Date.now();
    let url = address;
    if (url === undefined) {
      try {
        url = (await browser.tabs.get(tabId)).url;
      } catch {
        url = undefined;
      }
    }
    const page = resolvePage(url);
    url = undefined;
    const urlKey = page?.urlCode ? await hash(page.provider, page.urlCode) : null;
    const pageKey = page ? ((await pageKeys())[tabId] ?? null) : null;
    await write(contextObservation(ts, tabId, page, urlKey, pageKey));
  };

  const reportActiveTab = async (windowId: number) => {
    const [tab] = await browser.tabs.query({ active: true, windowId });
    if (tab?.id === undefined) return;
    await write({ kind: 'activeTab', ts: Date.now(), tabId: tab.id });
    await reportTab(tab.id, tab.url);
  };

  /** Re-reads the whole browser state, after a restart or when permissions change. */
  const snapshot = async () => {
    const ts = Date.now();
    const state = await browser.idle.queryState(IDLE_SECONDS);
    await write({ kind: 'idle', ts, state });
    const focused = await browser.windows.getLastFocused().catch(() => null);
    const windowFocused = Boolean(focused?.focused);
    await write({ kind: 'focus', ts, windowFocused });
    if (focused?.id !== undefined) await reportActiveTab(focused.id);
    // Ask open Xero pages to report their organisation again.
    const tabs = await browser.tabs.query({ url: XERO_HOSTS.map((h) => `https://${h}/*`) });
    for (const tab of tabs) {
      if (tab.id !== undefined)
        browser.tabs.sendMessage(tab.id, { type: 'report-org' }).catch(() => {});
    }
  };

  // ---- Start-up: the worker may have been stopped and restarted at any point. ----
  write({ kind: 'lifecycle', ts: Date.now(), event: 'sw-start' });
  enqueue(async () => {
    const stored = await browser.storage.local.get(PAUSED);
    if (stored[PAUSED])
      await record(await db(), { kind: 'lifecycle', ts: Date.now(), event: 'pause' });
  });
  enqueue(snapshot);

  browser.idle.setDetectionInterval(IDLE_SECONDS);
  browser.alarms.get(CHECKPOINT_ALARM).then((alarm) => {
    if (!alarm) browser.alarms.create(CHECKPOINT_ALARM, { periodInMinutes: 1 });
  });

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install' || reason === 'update') {
      write({ kind: 'lifecycle', ts: Date.now(), event: reason });
      enqueue(snapshot);
    }
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === CHECKPOINT_ALARM) write({ kind: 'checkpoint', ts: Date.now() });
  });

  browser.idle.onStateChanged.addListener((state) => {
    write({ kind: 'idle', ts: Date.now(), state });
  });

  browser.windows.onFocusChanged.addListener((windowId) => {
    const windowFocused = windowId !== browser.windows.WINDOW_ID_NONE;
    write({ kind: 'focus', ts: Date.now(), windowFocused });
    if (windowFocused) enqueue(() => reportActiveTab(windowId));
  });

  browser.tabs.onActivated.addListener(({ tabId }) => {
    write({ kind: 'activeTab', ts: Date.now(), tabId });
    enqueue(() => reportTab(tabId));
  });

  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.url !== undefined) {
      // A new page: forget what the previous page reported until this one reports.
      enqueue(async () => {
        await setPageKey(tabId, null);
        await reportTab(tabId, tab.url);
      });
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    enqueue(async () => {
      await setPageKey(tabId, null);
      await write(contextObservation(Date.now(), tabId, null, null, null));
    });
  });

  browser.permissions.onAdded.addListener(() => enqueue(snapshot));
  browser.permissions.onRemoved.addListener(() => enqueue(snapshot));

  browser.runtime.onMessage.addListener((raw: unknown, sender) => {
    const message = raw as Message;
    if (message?.type === 'xero-org' && sender.tab?.id !== undefined) {
      const tabId = sender.tab.id;
      const code = typeof message.code === 'string' ? message.code : null;
      enqueue(async () => {
        await setPageKey(tabId, code ? await hash('xero', code) : null);
        await reportTab(tabId);
      });
      return;
    }
    if (message?.type === 'pause' || message?.type === 'resume') {
      const paused = message.type === 'pause';
      // The popup follows the stored flag, so no reply is needed.
      enqueue(async () => {
        await browser.storage.local.set({ [PAUSED]: paused });
        await record(await db(), { kind: 'lifecycle', ts: Date.now(), event: message.type });
      });
    }
  });
});
