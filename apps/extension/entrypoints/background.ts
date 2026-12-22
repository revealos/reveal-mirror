import {
  guessTask,
  JOB_STATES,
  type JobState,
  type PageFeatures,
  type ProviderId,
  pageText,
  providerById,
  quickBooksCompanyId,
  RECORD_VERSION,
  sageBusinessId,
  smartModeMayRead,
  type WorkflowId,
} from '@mirror/core';
import { allowedAt, anyAppAllowed } from '../lib/apps.ts';
import {
  type ContextObservation,
  contextObservation,
  datedAnswer,
  resolvePage,
  type TaskOrigin,
} from '../lib/context.ts';
import {
  addFact,
  deleteEverything,
  deviceKey,
  ensureClient,
  type MirrorDB,
  nameClient,
  openMirrorDB,
  record,
} from '../lib/db.ts';
import { orgKey } from '../lib/hash.ts';
import type { Message, PanelState } from '../lib/messages.ts';
import { logged as practiceLogged, practiceServer } from '../lib/net/practice.ts';
import { pruneLog } from '../lib/net/requests.ts';
import { PAUSE_MS, PAUSED, pauseEnded, RESUME_ALARM, resumesAt } from '../lib/pause.ts';
import { membership, notePracticeClient, syncPractice } from '../lib/practice.ts';
import { checkReader, syncReaders } from '../lib/readers.ts';
import { CENTROIDS, ensureModelPage, MODEL_VERSION } from '../lib/smart/model.ts';
import { smartModeOn } from '../lib/smart/settings.ts';
import { currentWork, todaySummary, WORKFLOW_LABELS } from '../lib/summary.ts';

/**
 * Seconds without any keyboard or mouse input, anywhere on the computer, before the user counts as
 * away. Generous, because reading a report or a bank statement involves long spells without input.
 */
const IDLE_SECONDS = 600;
/** Each minute Mirror notes whether there was any input in that minute, so quiet time can be shown apart. */
const INPUT_SECONDS = 60;
const CHECKPOINT_ALARM = 'checkpoint';
/** Once a day, at a time picked at random when the practice is joined. */
const PRACTICE_ALARM = 'practice';
const PAGE_KEYS = 'pageKeys';
const PAGE_TASKS = 'pageTasks';
/** Tabs whose task smart mode recognised, so the panel can say it was recognised, not read. */
const SMART_TASKS = 'smartTasks';
/** How long a page has to draw before smart mode reads it. */
const SMART_DELAY_MS = 2500;
/** Tasks a page may report; anything else from a page is ignored. */
const WORKFLOWS = new Set(Object.keys(WORKFLOW_LABELS));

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
  /** What the last record for each tab said, since the worker or the browser started. */
  const lastRecord = new Map<number, ContextObservation>();
  /** Tabs whose page has said that it shows no client, until one is known. */
  const saidNone = new Set<number>();
  /**
   * True from the moment Pause is pressed until measuring is started again below. Read inside the
   * queue, so what happened before the press is still kept and nothing after it is.
   */
  const isPaused = async () => Boolean((await browser.storage.local.get(PAUSED))[PAUSED]);
  const put = async (observation: Obs) => {
    // While paused only the pause itself and starts of the worker are noted: nothing about tabs,
    // applications, clients or input.
    if (observation.kind !== 'lifecycle' && (await isPaused())) return;
    if (observation.kind === 'context') {
      const { ts: _ts, ...rest } = observation;
      const key = JSON.stringify(rest);
      if (lastContext.get(observation.tabId) === key) return;
      lastContext.set(observation.tabId, key);
      lastRecord.set(observation.tabId, observation);
      if (observation.orgKey !== null || observation.provider === null)
        saidNone.delete(observation.tabId);
    } else if (
      observation.kind === 'lifecycle' &&
      observation.event !== 'pause' &&
      observation.event !== 'resume'
    ) {
      // The engine forgets browser state at a start, install or update, so it must be stated again.
      lastContext.clear();
      lastRecord.clear();
      saidNone.clear();
    }
    await record(await db(), observation);
  };
  const write = (observation: Obs) => enqueue(() => put(observation));

  const hash = async (provider: string, code: string) => {
    const key = await orgKey(await deviceKey(await db()), provider, code);
    await ensureClient(await db(), key, Date.now());
    await notePracticeClient(await db(), key, provider, code);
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
  const smartTasks = async (): Promise<Record<string, true>> =>
    ((await browser.storage.session.get(SMART_TASKS))[SMART_TASKS] as Record<string, true>) ?? {};
  const setPageTask = async (tabId: number, task: WorkflowId | null, smart = false) => {
    const tasks = await pageTasks();
    if (task) tasks[tabId] = task;
    else delete tasks[tabId];
    const flagged = await smartTasks();
    if (task && smart) flagged[tabId] = true;
    else delete flagged[tabId];
    await browser.storage.session.set({ [PAGE_TASKS]: tasks, [SMART_TASKS]: flagged });
  };

  // ---- Smart mode: recognises a page from its interface labels, with a model on this device.
  // Each new page in a tab gets a new generation; a reading that finishes after the person has
  // moved on is dropped.
  const generation = new Map<number, number>();
  const smartTried = new Map<number, number>();
  const pageGeneration = (tabId: number) => generation.get(tabId) ?? 0;
  /** When the page now in each tab opened, for as long as this worker has seen it. */
  const openedAt = new Map<number, number>();
  const nextPage = (tabId: number) => {
    generation.set(tabId, pageGeneration(tabId) + 1);
    openedAt.set(tabId, Date.now());
  };

  const smartRead = async (tabId: number, provider: ProviderId, gen: number) => {
    if (pageGeneration(tabId) !== gen || !(await smartModeOn()) || (await isPaused())) return;
    let features: PageFeatures | null | undefined;
    try {
      // The tab may have moved on while this waited. Look at where it is now, read only if that
      // page is still one smart mode may read, and name the page so the reader can refuse any other.
      const address = (await browser.tabs.get(tabId)).url;
      const page = resolvePage(address);
      const current = page && providerById(page.provider);
      if (!(await allowedAt(address))) return;
      if (pageGeneration(tabId) !== gen || !page || page.provider !== provider) return;
      if (page.workflow !== 'other' || !current || !smartModeMayRead(current)) return;
      const { host, pathname, hash: route } = new URL(address ?? '');
      await browser.scripting.executeScript({
        target: { tabId },
        func: (named: string) => {
          (globalThis as { __mirrorRead?: string }).__mirrorRead = named;
        },
        args: [host + pathname + route],
      });
      const [frame] = await browser.scripting.executeScript({
        target: { tabId },
        files: ['/smart-reader.js'],
      });
      features = frame?.result as PageFeatures | null | undefined;
    } catch {
      return;
    }
    if (!features || pageGeneration(tabId) !== gen) return;
    await ensureModelPage();
    const vector: unknown = await browser.runtime
      .sendMessage({
        target: 'offscreen',
        type: 'smart-embed',
        text: pageText({ ...features, app: provider }),
      })
      .catch(() => null);
    if (!Array.isArray(vector) || pageGeneration(tabId) !== gen) return;
    const guess = guessTask(vector as number[], CENTROIDS);
    if (!guess || guess.task === 'other') return;
    enqueue(async () => {
      if (pageGeneration(tabId) !== gen || (await isPaused())) return;
      await setPageTask(tabId, guess.task, true);
      await reportTab(tabId, undefined, openedAt.get(tabId));
    });
  };

  /** Reads a page once, after it has drawn, when nothing else said which task it is for. */
  const scheduleSmart = (tabId: number, provider: ProviderId) => {
    const gen = pageGeneration(tabId);
    if (smartTried.get(tabId) === gen) return;
    smartTried.set(tabId, gen);
    setTimeout(() => {
      smartRead(tabId, provider, gen).catch(() => {});
    }, SMART_DELAY_MS);
  };

  const reportTab = async (tabId: number, address?: string, since?: number) => {
    // Before anything is looked at: a client opened during a pause must not become a record.
    if (await isPaused()) return;
    const ts = Date.now();
    let url = address;
    if (url === undefined) {
      try {
        url = (await browser.tabs.get(tabId)).url;
      } catch {
        url = undefined;
      }
    }
    const seen = resolvePage(url);
    // A tab lent by a click on the toolbar button shows its address too, so ask what was allowed.
    const page = seen && (await allowedAt(url)) ? seen : null;
    url = undefined;
    let task: TaskOrigin = { source: page && page.workflow !== 'other' ? 'address' : 'none' };
    // An address that does not say the task may be recognised by its layout, or by smart mode.
    if (page?.workflow === 'other') {
      const known = (await pageTasks())[tabId];
      if (known) {
        page.workflow = known;
        task = (await smartTasks())[tabId]
          ? { source: 'model', model: MODEL_VERSION }
          : { source: 'layout' };
      }
    }
    // Still unknown: smart mode may recognise it from what the page says.
    if (page?.workflow === 'other') {
      const provider = providerById(page.provider);
      if (provider && smartModeMayRead(provider)) scheduleSmart(tabId, page.provider);
    }
    const urlKey = page?.urlCode ? await hash(page.provider, page.urlCode) : null;
    const pageKey = page ? ((await pageKeys())[tabId] ?? null) : null;
    const recordKey = page?.record
      ? await orgKey(
          await deviceKey(await db()),
          page.provider,
          `record\u0000${page.record.type}\u0000${page.record.code}`,
        )
      : null;
    const seenNow = contextObservation(ts, tabId, page, urlKey, pageKey, task, recordKey);
    // A page without a client may have been followed by this one without a record of its own.
    const notBefore = saidNone.has(tabId) ? (openedAt.get(tabId) ?? ts) : 0;
    await put(datedAnswer(seenNow, since, lastRecord.get(tabId), notBefore));
  };

  const reportActiveTab = async (windowId: number) => {
    if (await isPaused()) return;
    const [tab] = await browser.tabs.query({ active: true, windowId });
    if (tab?.id === undefined) return;
    await put({ kind: 'activeTab', ts: Date.now(), tabId: tab.id });
    await reportTab(tab.id, tab.url);
  };

  /** Re-reads the whole browser state, after a restart or when permissions change. */
  const snapshot = async () => {
    if (!(await isPaused())) await reportState();
    // Afterwards, so that measuring does not wait for it. This also asks open accounting pages to
    // report their organisation again. If it fails, the next start or change of permission tries
    // again.
    await syncReaders().catch((error: unknown) => console.error('Mirror:', error));
  };

  const reportState = async () => {
    const ts = Date.now();
    // The test build treats the machine as in use: system idle time depends on whoever is at the
    // keyboard while the tests run.
    const state = __MIRROR_E2E__ ? 'active' : await browser.idle.queryState(IDLE_SECONDS);
    await put({ kind: 'idle', ts, state });
    const focused = await browser.windows.getLastFocused().catch(() => null);
    const windowFocused = Boolean(focused?.focused);
    await put({ kind: 'focus', ts, windowFocused });
    if (focused?.id !== undefined) await reportActiveTab(focused.id);
  };

  /** Starts measuring from nothing: the browser state is read again in full. */
  const start = async () => {
    const now = Date.now();
    await put({ kind: 'lifecycle', ts: now, event: 'sw-start' });
    const stored = (await browser.storage.local.get(PAUSED))[PAUSED];
    const until = resumesAt(stored, now);
    if (until !== null) {
      await browser.storage.local.set({ [PAUSED]: until });
      browser.alarms.create(RESUME_ALARM, { when: until });
      await put({ kind: 'lifecycle', ts: now, event: 'pause' });
    } else if (stored) {
      // The pause ended while the browser was closed.
      await endPause(now);
    }
    await snapshot();
    await pruneLog(await db(), now);
  };

  /**
   * Notes the end of a pause and lets observations through again. Nothing was noted during it, so
   * what was open before says nothing about now: a start makes the engine forget it. The end is
   * noted before the flag is cleared, so a stop in between leaves the pause to be ended again.
   */
  const endPause = async (now: number) => {
    const ts = pauseEnded((await browser.storage.local.get(PAUSED))[PAUSED], now);
    // The start goes first, so a stop between the two cannot leave the earlier tab counting.
    await put({ kind: 'lifecycle', ts, event: 'sw-start' });
    await put({ kind: 'lifecycle', ts, event: 'resume' });
    await browser.storage.local.set({ [PAUSED]: false });
    await browser.alarms.clear(RESUME_ALARM);
    smartTried.clear();
  };

  const setPaused = async (paused: boolean) => {
    const now = Date.now();
    if (!paused) {
      await endPause(now);
      await snapshot();
      return;
    }
    const until = now + PAUSE_MS;
    await browser.storage.local.set({ [PAUSED]: until });
    browser.alarms.create(RESUME_ALARM, { when: until });
    await put({ kind: 'lifecycle', ts: now, event: 'pause' });
  };

  /** Sets the daily turn for a Mirror in a practice, and clears it for one that is not. */
  const schedulePractice = async () => {
    // The browser test adds from the page, where its requests can be answered.
    if (__MIRROR_E2E__) return;
    const member = await membership(await db());
    const existing = await browser.alarms.get(PRACTICE_ALARM);
    if (!member || member.closed) {
      if (existing) await browser.alarms.clear(PRACTICE_ALARM);
      return;
    }
    if (!existing) {
      browser.alarms.create(PRACTICE_ALARM, {
        delayInMinutes: 1 + Math.random() * 1439,
        periodInMinutes: 1440,
      });
    }
  };

  // ---- Start-up: the worker may have been stopped and restarted at any point. ----
  enqueue(start);
  schedulePractice();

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
    if (alarm.name === RESUME_ALARM) {
      enqueue(() => setPaused(false));
      return;
    }
    if (alarm.name === PRACTICE_ALARM) {
      // Not in the queue: a slow connection must not hold up measuring.
      (async () => {
        const mirror = await db();
        const member = await membership(mirror);
        if (member && !member.closed) {
          await practiceLogged(mirror, 'Practice total, sealed', () =>
            syncPractice(mirror, practiceServer, Date.now()),
          );
        }
        await schedulePractice();
      })().catch(() => undefined);
      return;
    }
    if (alarm.name !== CHECKPOINT_ALARM) return;
    enqueue(async () => {
      const ts = Date.now();
      const stored = (await browser.storage.local.get(PAUSED))[PAUSED];
      if (stored) {
        // The alarm that ends a pause can be lost with the browser's own state.
        if (resumesAt(stored, ts) === null) await setPaused(false);
        return;
      }
      const input = __MIRROR_E2E__
        ? true
        : (await browser.idle.queryState(INPUT_SECONDS)) === 'active';
      await put({ kind: 'checkpoint', ts, v: RECORD_VERSION, input });
    });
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

  browser.tabs.onActivated.addListener(({ tabId, windowId }) => {
    const ts = Date.now();
    enqueue(async () => {
      // A tab can also change in a window behind the one in use, which is not a change of work.
      const inUse = await browser.windows.getLastFocused().catch(() => null);
      if (!inUse || inUse.id === windowId) await put({ kind: 'activeTab', ts, tabId });
      await reportTab(tabId);
    });
  });

  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    // Without the "tabs" permission Chrome reports the address only for enabled sites, so a tab
    // leaving Xero for another site shows up only as a page starting to load. Both mean a new
    // page: forget what the previous page reported, then classify the tab again. An address
    // Mirror may not see is reported as no provider.
    if (change.url !== undefined || change.status === 'loading') {
      const address = change.url !== undefined ? tab.url : undefined;
      nextPage(tabId);
      enqueue(async () => {
        await setPageKey(tabId, null);
        await setPageTask(tabId, null);
        await reportTab(tabId, address);
      });
    }
    if (change.status === 'complete') checkReader(tabId, tab.url).catch(() => undefined);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    // Counted as a new page, so a reading still under way for the closed tab is dropped.
    nextPage(tabId);
    smartTried.delete(tabId);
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
    if (
      message?.type === 'mark-state' &&
      (fromPanel || fromMirror) &&
      JOB_STATES.includes(message.state as JobState)
    ) {
      (async () => {
        const now = Date.now();
        const work = await currentWork(await db(), now);
        if (work) {
          await addFact(await db(), {
            kind: 'state',
            ts: now,
            orgKey: work.orgKey,
            workflow: work.workflow,
            state: message.state as JobState,
          });
        }
        sendResponse(Boolean(work));
      })().catch(() => sendResponse(false));
      return true;
    }
    if (
      message?.type === 'name-client' &&
      (fromPanel || fromMirror) &&
      Number.isInteger(message.client) &&
      typeof message.name === 'string'
    ) {
      (async () =>
        sendResponse(await nameClient(await db(), message.client, message.name)))().catch(() =>
        sendResponse(false),
      );
      return true;
    }
    if (message?.type === 'panel-state' && fromPanel) {
      (async () => {
        const state: PanelState = {
          summary: await todaySummary(await db(), Date.now()),
          resumesAt: resumesAt((await browser.storage.local.get(PAUSED))[PAUSED], Date.now()),
          enabled: await anyAppAllowed(),
        };
        sendResponse(state);
      })().catch(() => sendResponse(null));
      return true;
    }
    if (
      (message?.type === 'open-dashboard' ||
        message?.type === 'open-welcome' ||
        message?.type === 'open-week') &&
      fromPanel
    ) {
      const page =
        message.type === 'open-dashboard'
          ? '/dashboard.html'
          : message.type === 'open-week'
            ? '/week.html?week=this'
            : '/welcome.html';
      browser.tabs.create({ url: browser.runtime.getURL(page) });
      return;
    }
    if (message?.type === 'practice-changed' && fromMirror) {
      schedulePractice().catch(() => undefined);
      return;
    }
    if (message?.type === 'delete-all' && fromMirror) {
      enqueue(async () => {
        await deleteEverything(await db());
        await browser.storage.session.clear();
        await schedulePractice();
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
      const { since } = message;
      const from = sender.url;
      enqueue(async () => {
        // A reader may still be running in a tab when its site is removed. Nothing it says is kept.
        // While paused it is dropped too, and asked for again when measuring starts.
        const known =
          code && !(await isPaused()) && (await allowedAt(from))
            ? await hash(provider, code)
            : null;
        await setPageKey(tabId, known);
        if (!known) saidNone.add(tabId);
        await reportTab(tabId, undefined, known ? since : undefined);
      });
      return;
    }
    if (message?.type === 'page-task' && sender.tab?.id !== undefined) {
      const tabId = sender.tab.id;
      const task =
        typeof message.task === 'string' && WORKFLOWS.has(message.task)
          ? (message.task as WorkflowId)
          : null;
      const from = sender.url;
      enqueue(async () => {
        await setPageTask(tabId, !(await isPaused()) && (await allowedAt(from)) ? task : null);
        await reportTab(tabId, undefined, task ? openedAt.get(tabId) : undefined);
      });
      return;
    }
    if ((message?.type === 'pause' || message?.type === 'resume') && (fromMirror || fromPanel)) {
      // The popup follows the stored value, so no reply is needed.
      enqueue(() => setPaused(message.type === 'pause'));
    }
  });
});
