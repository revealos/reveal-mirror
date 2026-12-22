import { describe, expect, it } from 'vitest';
import { limiter } from './limiter.ts';

const HOUR = 3_600_000;

describe('limiter', () => {
  it('forgets an address a day after its last request, and keeps one still sending', () => {
    let t = 0;
    const limit = limiter({ perWindow: 5, windowMs: HOUR, perDay: 20 }, () => t);
    limit.tooMany('192.0.2.1');
    limit.tooMany('192.0.2.2');
    t = 23 * HOUR;
    limit.tooMany('192.0.2.2');
    limit.sweep();
    expect(limit.size()).toBe(2);
    t = 24 * HOUR;
    limit.sweep();
    expect(limit.size()).toBe(1);
    t = 47 * HOUR;
    limit.sweep();
    expect(limit.size()).toBe(0);
  });

  it('refuses an address past its limit, and no other', () => {
    const limit = limiter({ perWindow: 2, windowMs: HOUR, perDay: 20 }, () => 0);
    expect(limit.tooMany('192.0.2.1')).toBe(false);
    expect(limit.tooMany('192.0.2.1')).toBe(false);
    expect(limit.tooMany('192.0.2.1')).toBe(true);
    expect(limit.tooMany('192.0.2.2')).toBe(false);
  });
});
