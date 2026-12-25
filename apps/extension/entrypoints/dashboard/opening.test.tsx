import 'fake-indexeddb/auto';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadMonths } from '../../lib/ask-months.ts';
import { DB_NAME, type MirrorDB, openMirrorDB } from '../../lib/db.ts';
import { followUp } from '../../lib/impact.ts';
import { matterOf, savePutAway } from '../../lib/insights.ts';
import { Insights } from './Insights.tsx';
import { opening, orNull } from './useProfit.ts';

vi.mock('../../lib/impact.ts', () => ({ followUp: vi.fn() }));

const NOW = Date.UTC(2026, 11, 18, 12);
const matter = matterOf('one', 'Ask for paperwork on a set day', '2h 00m less.');
let n = 0;
let db: MirrorDB;

beforeAll(() => {
  Object.assign(globalThis, { browser: { runtime: { getURL: (path: string) => path } } });
});
beforeEach(async () => {
  db = await openMirrorDB(`${DB_NAME}-opening-${++n}`);
  vi.mocked(followUp).mockReset().mockResolvedValue(matter);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('what the dashboard opens with', () => {
  it('has a measured change in it from the first time it is drawn', async () => {
    const months = await loadMonths(db, NOW, NOW);
    if (!months) throw new Error('expected a month');
    const opened = await opening(db, NOW);
    expect(opened).toEqual({ away: {}, measured: matter });
    const page = renderToStaticMarkup(
      <Insights
        months={months}
        opened={opened}
        db={async () => db}
        onShow={() => undefined}
        fallback={<p>Nothing else</p>}
      />,
    );
    expect(page).toContain('is ready to look at');
    expect(page).not.toContain('Nothing else');
  });

  it('goes on without the measured change when it cannot be worked out', async () => {
    const away = { fee: { until: null, weight: 1 } };
    await savePutAway(db, away);
    vi.mocked(followUp).mockRejectedValue(new Error('no'));
    expect(await opening(db, NOW)).toEqual({ away, measured: null });
  });
});

describe('a part the page waits for but does not need', () => {
  it('is over whether it loads or fails, so what waits for it is always shown', async () => {
    expect(await orNull(async () => 1)).toBe(1);
    expect(await orNull(() => Promise.reject(new Error('no')))).toBeNull();
    expect(
      await orNull(() => {
        throw new Error('no');
      }),
    ).toBeNull();
    expect(console.error).toHaveBeenCalledTimes(2);
  });
});
