import {
  type ProviderId,
  providerById,
  quickBooksCompanyId,
  sageBusinessId,
  type WorkflowId,
} from '@mirror/core';
import { APP_ORIGINS, anyAppAllowed } from '../lib/apps.ts';
import { contextObservation, resolvePage } from '../lib/context.ts';
import {
  deleteEverything,
  deviceKey,
  ensureClient,
  type MirrorDB,
  openMirrorDB,
  record,
} from '../lib/db.ts';
import { orgKey } from '../lib/hash.ts';
import type { Message, PanelState } from '../lib/messages.ts';
import { todaySummary, WORKFLOW_LABELS } from '../lib/summary.ts';

/**
 * Seconds without any keyboard or mouse input, anywhere on the computer, before the user counts as
 * away. Generous, because reading a report or a bank statement involves long spells without input.
 */
const IDLE_SECONDS = 600;
const CHECKPOINT_ALARM = 'checkpoint';
const PAGE_KEYS = 'pageKeys';
const PAGE_TASKS = 'pageTasks';
/** Tasks a page may report; anything else from a page is ignored. */
const WORKFLOWS = new Set(Object.keys(WORKFLOW_LABELS));
const PAUSED = 'paused';

/** Applications whose pages report the business they show. Anything else is ignored. */
function pageOrgProvider(value: unknown): ProviderId | null {
  return typeof value === 'string' && providerById(value as ProviderId)
    ? (value as ProviderId)
    : null;
}

/** A business identifier a page reported, if it has the shape that application uses. */
function pageOrgCode(provider: ProviderId, value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null;
  if (provider === 'xero') return /^![A-Za-z0-9!]{3,12}$/.test(value) ? value : null;
  if (provider === 'sage') return sageBusinessId(value);
  if (provider === 'quickbooks') return quickBooksCompanyId(value);
  return null;
}

export default defineBackground(() => {
  let dbPromise: Promise<MirrorDB> | null = null;
  const db = () => {
    dbPromise ??= openMirrorDB();
    return dbPromise;
  };

  type Obs = Parameters<typeof record>[1];

  // Work is serialised so observations land in the order they happened. Code already running in
  // the queue must call `put` directly: awaiting `write` from inside queued work would wait on
  // itself.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = (work: () => Promise<unknown>): void => {
    queue = queue.then(work).catch((error: unknown) => console.error('Mirror:', error));
  };
  /** The last context written per tab, so a page that fires several events is stored once. */
  const lastContext = new Map<number, string>();
  const put = async (observation: Obs) => {
    if (observation.kind === 'context') {
      const { ts: _ts, ...rest } = observation;
      const key = JSON.stringify(rest);
      if (lastContext.get(observation.tabId) === key) return;
      lastContext.set(observation.tabId, key);
    } else if (
      observation.kind === 'lifecycle' &&
      observation.event !== 'pause' &&
      observation.event !== 'resume'
    ) {
      // The engine forgets browser state at a start, install or update, so it must be stated again.
      lastContext.clear();
    }
    await record(await db(), observation);
  };
  const write = (observation: Obs) => enqueue(() => put(observation));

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

  /** Tasks recognised from page layouts, per tab. Session storage, so never on disk. */
  const pageTasks = async (): Promise<Record<string, WorkflowId>> =>
    ((await browser.storage.session.get(PAGE_TASKS))[PAGE_TASKS] as Record<string, WorkflowId>) ??
    {};
  const setPageTask = async (tabId: number, task: WorkflowId | null) => {
    const tasks = await pageTasks();
    if (task) tasks[tabId] = task;
    else delete tasks[tabId];
    await browser.storage.session.set({ [PAGE_TASKS]: tasks });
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
    // An address that does not say the task may be recognised by its layout instead.
    if (page?.workflow === 'other') page.workflow = (await pageTasks())[tabId] ?? 'other';
    const urlKey = page?.urlCode ? await hash(page.provider, page.urlCode) : null;
    const pageKey = page ? ((await pageKeys())[tabId] ?? null) : null;
    await put(contextObservation(ts, tabId, page, urlKey, pageKey));
  };

  const reportActiveTab = async (windowId: number) => {
    const [tab] = await browser.tabs.query({ active: true, windowId });
    if (tab?.id === undefined) return;
    await put({ kind: 'activeTab', ts: Date.now(), tabId: tab.id });
    await reportTab(tab.id, tab.url);
  };

  /** Re-reads the whole browser state, after a restart or when permissions change. */
  const snapshot = async () => {
    const ts = Date.now();
    // The test build treats the machine as in use: system idle time depends on whoever is at the
    // keyboard while the tests run.
    const state = __MIRROR_E2E__ ? 'active' : await browser.idle.queryState(IDLE_SECONDS);
    await put({ kind: 'idle', ts, state });
    const focused = await browser.windows.getLastFocused().catch(() => null);
    const windowFocused = Boolean(focused?.focused);
    await put({ kind: 'focus', ts, windowFocused });
    if (focused?.id !== undefined) await reportActiveTab(focused.id);
    // Ask open accounting pages to report their organisation again.
    const tabs = await browser.tabs.query({ url: [...APP_ORIGINS] });
    for (const tab of tabs) {
      if (tab.id !== undefined)
        browser.tabs.sendMessage(tab.id, { type: 'report-org' }).catch(() => {});
    }
  };

  /** Starts measuring from nothing: the browser state is read again in full. */
  const start = async () => {
    await put({ kind: 'lifecycle', ts: Date.now(), event: 'sw-start' });
    const stored = await browser.storage.local.get(PAUSED);
    if (stored[PAUSED]) await put({ kind: 'lifecycle', ts: Date.now(), event: 'pause' });
    await snapshot();
  };

  // ---- Start-up: the worker may have been stopped and restarted at any point. ----
  enqueue(start);

  browser.idle.setDetectionInterval(IDLE_SECONDS);
  browser.alarms.get(CHECKPOINT_ALARM).then((alarm) => {
    if (!alarm) browser.alarms.create(CHECKPOINT_ALARM, { periodInMinutes: 1 });
  });

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install' || reason === 'update') {
      write({ kind: 'lifecycle', ts: Date.now(), event: reason });
      enqueue(snapshot);
    }
    // Setting up needs the browser's permission prompt, which only Mirror's own pages can show.
    if (reason === 'install' && !__MIRROR_E2E__) {
      browser.tabs.create({ url: browser.runtime.getURL('/welcome.html') });
    }
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === CHECKPOINT_ALARM) write({ kind: 'checkpoint', ts: Date.now() });
  });

  browser.idle.onStateChanged.addListener((state) => {
    if (__MIRROR_E2E__) return;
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
    // Without the "tabs" permission Chrome reports the address only for enabled sites, so a tab
    // leaving Xero for another site shows up only as a page starting to load. Both mean a new
    // page: forget what the previous page reported, then classify the tab again. An address
    // Mirror may not see is reported as no provider.
    if (change.url !== undefined || change.status === 'loading') {
      const address = change.url !== undefined ? tab.url : undefined;
      enqueue(async () => {
        await setPageKey(tabId, null);
        await setPageTask(tabId, null);
        await reportTab(tabId, address);
      });
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    enqueue(async () => {
      await setPageKey(tabId, null);
      await setPageTask(tabId, null);
      await put(contextObservation(Date.now(), tabId, null, null, null));
    });
  });

  browser.permissions.onAdded.addListener(() => enqueue(snapshot));
  browser.permissions.onRemoved.addListener(() => enqueue(snapshot));

  // The toolbar button shows Mirror's panel over the page in front of the user. Chrome lends
  // Mirror that one tab for the click (activeTab); the panel reads nothing from it. Pages that
  // Chrome closes to every extension, such as its own settings, get the popup instead.
  const POPUP = 'popup.html';
  browser.action.onClicked.addListener(async (tab) => {
    if (tab.id === undefined) return;
    try {
      await browser.scripting.executeScript({ target: { tabId: tab.id }, files: ['/panel.js'] });
    } catch {
      await browser.action.setPopup({ tabId: tab.id, popup: POPUP });
      await browser.action.openPopup({ windowId: tab.windowId }).catch(() => {});
    }
  });
  browser.tabs.onUpdated.addListener((tabId, change) => {
    // A new page may allow the panel again.
    if (change.status === 'loading') browser.action.setPopup({ tabId, popup: '' }).catch(() => {});
  });

  browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    const message = raw as Message;
    // Only Mirror's own pages may delete, never a script running on a web page.
    const fromMirror = sender.url?.startsWith(browser.runtime.getURL('/')) ?? false;
    // Mirror's own script in a page: the panel, or the Xero reader. Web pages cannot message Mirror.
    const fromPanel = sender.id === browser.runtime.id && sender.tab?.id !== undefined;
    if (message?.type === 'panel-state' && fromPanel) {
      (async () => {
        const state: PanelState = {
          summary: await todaySummary(await db(), Date.now()),
          paused: Boolean((await browser.storage.local.get(PAUSED))[PAUSED]),
          enabled: await anyAppAllowed(),
        };
        sendResponse(state);
      })().catch(() => sendResponse(null));
      return true;
    }
    if ((message?.type === 'open-dashboard' || message?.type === 'open-welcome') && fromPanel) {
      const page = message.type === 'open-dashboard' ? '/dashboard.html' : '/welcome.html';
      browser.tabs.create({ url: browser.runtime.getURL(page) });
      return;
    }
    if (message?.type === 'delete-all' && fromMirror) {
      enqueue(async () => {
        await deleteEverything(await db());
        await browser.storage.session.clear();
        await start();
      });
      enqueue(async () => sendResponse(true));
      // Keeps the channel open for the reply.
      return true;
    }
    if (message?.type === 'page-org' && sender.tab?.id !== undefined) {
      const tabId = sender.tab.id;
      const provider = pageOrgProvider(message.provider);
      const code = provider ? pageOrgCode(provider, message.code) : null;
      if (!provider) return;
      enqueue(async () => {
        await setPageKey(tabId, code ? await hash(provider, code) : null);
        await reportTab(tabId);
      });
      return;
    }
    if (message?.type === 'page-task' && sender.tab?.id !== undefined) {
      const tabId = sender.tab.id;
      const task =
        typeof message.task === 'string' && WORKFLOWS.has(message.task)
          ? (message.task as WorkflowId)
          : null;
      enqueue(async () => {
        await setPageTask(tabId, task);
        await reportTab(tabId);
      });
      return;
    }
    if ((message?.type === 'pause' || message?.type === 'resume') && (fromMirror || fromPanel)) {
      const paused = message.type === 'pause';
      // The popup follows the stored flag, so no reply is needed.
      enqueue(async () => {
        await browser.storage.local.set({ [PAUSED]: paused });
        await put({ kind: 'lifecycle', ts: Date.now(), event: message.type });
      });
    }
  });
});
