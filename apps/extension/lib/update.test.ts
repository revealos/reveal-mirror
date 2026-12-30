import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkForUpdate,
  noteUpdate,
  reopenPages,
  updateNow,
  updateReady,
  updateWhileAway,
} from './update.ts';

const area = () => {
  const kept: Record<string, unknown> = {};
  return {
    kept,
    get: async (key: string) => (key in kept ? { [key]: kept[key] } : {}),
    set: async (values: object) => void Object.assign(kept, values),
    remove: async (key: string) => void delete kept[key],
  };
};
let fake: ReturnType<typeof build>;
const build = () => ({
  storage: { session: area(), local: area() },
  idle: { queryState: vi.fn(async (_: number) => 'idle') },
  tabs: { create: vi.fn(async (_: object) => ({})) },
  runtime: {
    getManifest: () => ({ version: '1.3.0' }),
    getURL: (path: string) => `chrome-extension://mirror${path}`,
    getContexts: vi.fn(async (_: object): Promise<object[]> => []),
    reload: vi.fn(),
    requestUpdateCheck: vi.fn(async (): Promise<unknown> => ({ status: 'no_update' })),
  },
});
beforeEach(() => {
  fake = build();
  vi.stubGlobal('browser', fake);
});
afterEach(() => vi.unstubAllGlobals());

describe('a new version', () => {
  it('is ready only once the browser has it, and not once it is in use', async () => {
    expect(await updateReady()).toBeNull();
    await noteUpdate('1.4.0');
    expect(await updateReady()).toBe('1.4.0');
    await noteUpdate('1.3.0');
    expect(await updateReady()).toBeNull();
  });

  const open = (...pages: string[]) =>
    fake.runtime.getContexts.mockResolvedValueOnce(
      pages.map((p) => ({ documentUrl: `chrome-extension://mirror/${p}` })),
    );

  it('is put in place on request, and the pages that were open come back once', async () => {
    expect(await updateNow(null, 0)).toBe(false);
    expect(fake.runtime.reload).not.toHaveBeenCalled();
    await noteUpdate('1.4.0');
    open('week.html?week=this', 'dashboard.html#clients');
    expect(await updateNow('chrome-extension://mirror/dashboard.html', 0)).toBe(true);
    expect(fake.runtime.reload).toHaveBeenCalledOnce();
    await reopenPages(5_000);
    await reopenPages(6_000);
    expect(fake.tabs.create.mock.calls).toEqual([
      [{ url: 'chrome-extension://mirror/week.html?week=this', active: false }],
      [{ url: 'chrome-extension://mirror/dashboard.html', active: true }],
    ]);
  });

  it('opens nothing long after, or when no page was open', async () => {
    await noteUpdate('1.4.0');
    open('dashboard.html');
    await updateNow(null, 0);
    await reopenPages(10 * 60_000);
    await updateNow(null, 0);
    await reopenPages(1);
    expect(fake.tabs.create).not.toHaveBeenCalled();
  });

  it('waits while the person is there, or has one of Mirror’s pages open', async () => {
    expect(await updateWhileAway(600, 0)).toBe(false);
    await noteUpdate('1.4.0');
    fake.idle.queryState.mockResolvedValueOnce('active');
    expect(await updateWhileAway(600, 0)).toBe(false);
    fake.runtime.getContexts.mockResolvedValueOnce([{}]);
    expect(await updateWhileAway(600, 0)).toBe(false);
    expect(fake.runtime.reload).not.toHaveBeenCalled();
    expect(await updateWhileAway(600, 0)).toBe(true);
    expect(fake.idle.queryState).toHaveBeenLastCalledWith(600);
    expect(fake.runtime.reload).toHaveBeenCalledOnce();
  });

  it.each([
    [{ status: 'no_update' }, 'newest'],
    [{ status: 'update_available', version: '1.4.0' }, 'found'],
    [{ status: 'throttled' }, 'later'],
    ['throttled', 'later'],
    [undefined, 'failed'],
  ])('reads %j from the browser as %s', async (answer, found) => {
    fake.runtime.requestUpdateCheck.mockResolvedValueOnce(answer);
    expect(await checkForUpdate()).toBe(found);
  });

  it('says so when the browser cannot look', async () => {
    fake.runtime.requestUpdateCheck.mockRejectedValueOnce(new Error('offline'));
    expect(await checkForUpdate()).toBe('failed');
  });
});
