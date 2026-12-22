import { describe, expect, it } from 'vitest';
import { PAUSE_MS, pausedLine, pauseEnded, resumesAt } from './pause.ts';

describe('resumesAt', () => {
  it('reads a stored end, an old open-ended pause, and no pause', () => {
    expect(resumesAt(5_000, 1_000)).toBe(5_000);
    expect(resumesAt(true, 1_000)).toBe(1_000 + PAUSE_MS);
    expect(resumesAt(500, 1_000)).toBeNull();
    expect(resumesAt(false, 1_000)).toBeNull();
    expect(resumesAt(undefined, 1_000)).toBeNull();
  });

  it('ends a pause when it was set to end, however late that is noticed', () => {
    expect(pauseEnded(5_000, 90_000)).toBe(5_000);
    expect(pauseEnded(5_000, 1_000)).toBe(1_000);
    expect(pauseEnded(true, 1_000)).toBe(1_000);
  });

  it('says when measuring starts again', () => {
    expect(pausedLine(new Date(2026, 11, 20, 11, 20).getTime())).toBe('Paused until 11:20');
  });
});
