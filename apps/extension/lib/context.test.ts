import { describe, expect, it } from 'vitest';
import {
  type ContextObservation,
  contextObservation,
  datedAnswer,
  resolvePage,
  taskByMapping,
} from './context.ts';

const NOW = 1_000_000;
/** A record for one tab, of a Xero page unless `provider` says otherwise. */
const seen = (
  ts: number,
  client: string | null,
  provider: 'xero' | 'sage' | null = 'xero',
): ContextObservation =>
  contextObservation(
    ts,
    1,
    provider && { provider, urlCode: null, workflow: 'sales', record: null },
    null,
    client,
  );

describe('dating what a page says about itself', () => {
  const answer = seen(NOW, 'A');
  const date = (since: number | undefined, last?: ContextObservation, notBefore?: number) =>
    datedAnswer(answer, since, last, notBefore).ts;

  it('counts from when the page opened, not from when it had loaded', () => {
    expect(date(NOW - 1_400, seen(NOW - 1_300, null))).toBe(NOW - 1_300);
    // The page before this one never answered: its time is not this one's.
    expect(date(NOW - 4_000, seen(NOW - 14_000, null))).toBe(NOW - 4_000);
  });

  it('counts from now when nothing says since when, or nothing was recorded before', () => {
    expect(date(undefined, seen(NOW - 1_300, null))).toBe(NOW);
    expect(date(Number.NaN, seen(NOW - 1_300, null))).toBe(NOW);
    expect(date(NOW - 1_400)).toBe(NOW);
  });

  it('never covers time before the site was allowed, or in another application', () => {
    expect(date(NOW - 50_000, seen(NOW - 40_000, null, null))).toBe(NOW);
    expect(date(NOW - 50_000, seen(NOW - 40_000, null, 'sage'))).toBe(NOW);
  });

  it('never reaches back over another client, nor shares a moment with one', () => {
    expect(date(NOW - 50_000, seen(NOW - 40_000, 'B'))).toBe(NOW);
    expect(date(NOW - 50_000, seen(NOW, 'B'))).toBe(NOW + 1);
  });

  it('never covers an earlier page that said it shows no client', () => {
    expect(date(NOW - 50_000, seen(NOW - 40_000, null), NOW - 2_000)).toBe(NOW - 2_000);
  });

  it('never reaches back more than a minute, or into the future', () => {
    expect(date(NOW - 300_000, seen(NOW - 200_000, null))).toBe(NOW - 60_000);
    expect(date(NOW + 5_000, seen(NOW - 1_000, null))).toBe(NOW);
  });
});

describe('the kind of page', () => {
  it('is kept by name when the address gives no task, and the address never is', () => {
    const page = resolvePage('https://client-a.freeagent.com/my_money/12345/dividends?x=planted');
    expect(page).toMatchObject({ workflow: 'other', family: 'freeagent_dividends' });
    const record = contextObservation(1, 7, page, 'key', null);
    expect(record).toMatchObject({ v: 3, family: 'freeagent_dividends' });
    for (const part of ['12345', 'my_money', 'planted', 'client-a'])
      expect(JSON.stringify(record)).not.toContain(part);
  });

  it('is left out where the address gives the task, or the page is of no known kind', () => {
    expect(resolvePage('https://client-a.freeagent.com/bills')).not.toHaveProperty('family');
    expect(resolvePage('https://client-a.freeagent.com/overview')).not.toHaveProperty('family');
    expect(contextObservation(1, 7, null, null, null)).not.toHaveProperty('family');
  });

  it('gives a task only by an approved mapping, and only when nothing else has', () => {
    const files = resolvePage('https://go.xero.com/Docs/Folders');
    const validation = { pages: 'made-up' as const, on: '2026-12-01', tried: 5, right: 5 };
    const mappings = [{ family: 'xero_files' as const, task: 'purchases' as const, validation }];
    const list = {
      current: 2,
      sets: [
        { version: 1, mappings: [] },
        { version: 2, mappings },
      ],
    };
    expect(taskByMapping(files, list)).toBe('purchases');
    expect(taskByMapping(files, { ...list, current: 1 })).toBeNull();
    expect(taskByMapping(files && { ...files, workflow: 'sales' }, list)).toBeNull();
    // The list Mirror ships has none.
    expect(taskByMapping(files)).toBeNull();
    expect(taskByMapping(null, list)).toBeNull();
  });
});
