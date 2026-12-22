// Limits how often one address can send. An address is held only in memory, as a salted hash, and
// dropped once nothing has come from it for a day.
import { createHash, randomBytes } from 'node:crypto';

const DAY = 86_400_000;
const MAX_ADDRESSES = 50_000;

export interface Limits {
  perWindow: number;
  windowMs: number;
  perDay: number;
}

export interface Limiter {
  /** Counts one request from an address. True when it has sent too many. */
  tooMany(address: string): boolean;
  /** Drops every address nothing has come from for a day. */
  sweep(): void;
  /** How many addresses are held. */
  size(): number;
}

export function limiter(limits: Limits, now: () => number = Date.now): Limiter {
  const salt = randomBytes(16);
  const seen = new Map<string, number[]>();
  return {
    tooMany(address) {
      const key = createHash('sha256').update(salt).update(address).digest('base64url');
      const t = now();
      const recent = (seen.get(key) ?? []).filter((at) => t - at < DAY);
      if (seen.size > MAX_ADDRESSES) seen.clear();
      const inWindow = recent.filter((at) => t - at < limits.windowMs).length;
      if (inWindow >= limits.perWindow || recent.length >= limits.perDay) {
        seen.set(key, recent);
        return true;
      }
      seen.set(key, [...recent, t]);
      return false;
    },
    sweep() {
      const t = now();
      for (const [key, times] of seen) if (times.every((at) => t - at >= DAY)) seen.delete(key);
    },
    size: () => seen.size,
  };
}
