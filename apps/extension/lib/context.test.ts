import { describe, expect, it } from 'vitest';
import { type ContextObservation, contextObservation, datedAnswer } from './context.ts';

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
