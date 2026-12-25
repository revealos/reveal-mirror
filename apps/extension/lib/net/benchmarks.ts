// The third place in Mirror that can make a network request, and the only one that is switched
// off. No released build has an address for it: the build that tests it is given one on this
// computer, and wxt.config.ts refuses any other. With no address there is nothing here to call.
// scripts/check-network.mjs fails the build if a network API appears in any other file.
import { type Call, checkRelease, type Release } from '@mirror/core';

/** What the service said to a contributor's call. Anything else is an error, tried again later. */
export type Answer =
  | 'ok'
  /** Not taken: an invitation or a token it does not know. */
  | 'unknown'
  /** Not taken: older than something already done, or outside the days it is taken on. */
  | 'late'
  /** Not taken: not a call it accepts. */
  | 'invalid';

export interface BenchTransport {
  contribute(call: Call): Promise<Answer>;
  /** Every release published. The same file for everyone, asked for with nothing in the request. */
  releases(): Promise<Release[]>;
}

const TIMEOUT_MS = 15_000;
/** Far more than the releases kept could take, and little enough to read on any computer. */
const MOST_BYTES = 2_000_000;

async function ask(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, {
    ...init,
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

const serverAt = (base: string): BenchTransport => ({
  async contribute(call) {
    const { status } = await ask(`${base}/contribute`, {
      method: 'POST',
      // Plain text keeps this a simple request with no preflight; the body is JSON.
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(call),
    });
    if (status === 200) return 'ok';
    if (status === 403) return 'unknown';
    if (status === 409) return 'late';
    if (status === 400 || status === 413) return 'invalid';
    throw new Error(`contribute ${status}`);
  },
  async releases() {
    const response = await ask(`${base}/releases`, { method: 'GET' });
    if (!response.ok) throw new Error(`releases ${response.status}`);
    const text = await response.text();
    if (text.length > MOST_BYTES) throw new Error('releases too large');
    const { releases } = JSON.parse(text) as { releases?: unknown };
    if (!Array.isArray(releases)) throw new Error('not releases');
    // One that is not exactly as expected is left out, and nothing in it is shown.
    return releases.flatMap((r) => checkRelease(r) ?? []);
  },
});

/** Null in every released build, and then no part of Mirror offers comparisons or asks for them. */
export const benchServer: BenchTransport | null = __MIRROR_BENCH__
  ? serverAt(__MIRROR_BENCH__)
  : null;
export const benchHost = (): string => (__MIRROR_BENCH__ ? new URL(__MIRROR_BENCH__).host : '');
