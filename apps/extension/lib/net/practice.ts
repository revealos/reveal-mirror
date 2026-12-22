// The other place in Mirror that makes a network request, with requests.ts beside it. It runs only
// for a Mirror that is part of a practice: once a day, when the person asks to add now, and when
// the owner gives the practice a new code or closes it. What it sends is the practice id, a write
// token made from the practice key, the month, and the month sealed with the key, which the
// server cannot open.
//
// If, and only if, the practice owner switches on sharing with Reveal, the owner's Mirror also
// sends a finished month's hours per activity for the whole practice to SHARED_URL, with a random
// id and token of its own, and asks for them all to be removed when sharing is switched off.
// scripts/check-network.mjs fails the build if a network API appears in any other file.
import type { MirrorDB } from '../db.ts';
import type { PracticeTransport, ReadResult, WriteResult } from '../practice.ts';
import {
  mayHoldHours,
  monthToShare,
  type SharedTransport,
  shareTurn,
  sharing,
  stopSharing,
} from '../sharing.ts';
import { addToLog } from './requests.ts';

export const PRACTICE_URL = 'https://api.revealos.com/mirror/v1/practice';
export const SHARED_URL = 'https://api.revealos.com/mirror/v1/shared';
const TIMEOUT_MS = 15_000;

async function call(
  body: Record<string, unknown>,
  url: typeof PRACTICE_URL | typeof SHARED_URL = PRACTICE_URL,
): Promise<{ status: number; json: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      // Plain text keeps this a simple request with no preflight; the body is JSON.
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  } finally {
    clearTimeout(timer);
  }
}

/** Talks to Reveal's server. Errors and unexpected answers throw, so nothing is saved as added. */
export const practiceServer: PracticeTransport = {
  async read(practice, month, token): Promise<ReadResult> {
    const { status, json } = await call({ op: 'read', practice, token, month });
    if (status === 410) return { status: 'closed' };
    const body = json as { version?: unknown; ciphertext?: unknown } | null;
    if (status !== 200 || typeof body?.version !== 'number') throw new Error(`read ${status}`);
    return {
      status: 'ok',
      version: body.version,
      ciphertext: typeof body.ciphertext === 'string' ? body.ciphertext : null,
    };
  },
  async write(practice, month, token, version, ciphertext): Promise<WriteResult> {
    const { status } = await call({ op: 'write', practice, token, month, version, ciphertext });
    if (status === 200) return { status: 'ok' };
    if (status === 409) return { status: 'conflict' };
    if (status === 410) return { status: 'closed' };
    if (status === 400 || status === 413) return { status: 'refused' };
    throw new Error(`write ${status}`);
  },
  async close(practice, token): Promise<boolean> {
    try {
      const { status } = await call({ op: 'close', practice, token });
      // Already closed: an earlier request arrived and only its answer was lost.
      return status === 200 || status === 410;
    } catch {
      return false;
    }
  },
};

/** Talks to Reveal's server about the hours an owner chose to share. */
export const sharedServer: SharedTransport = {
  async put(share, token, month, hours) {
    return (await call({ op: 'put', share, token, month, hours }, SHARED_URL)).status === 200;
  },
  async remove(share, token) {
    try {
      return (await call({ op: 'remove', share, token }, SHARED_URL)).status === 200;
    } catch {
      return false;
    }
  },
};

/** Runs a practice call and notes it in the log shown in Settings. */
export async function logged<T>(
  db: MirrorDB,
  what: string,
  task: () => Promise<T>,
): Promise<T | false> {
  let result: T | false = false;
  try {
    result = await task();
  } catch {
    result = false;
  }
  await addToLog(db, {
    at: Date.now(),
    host: new URL(PRACTICE_URL).host,
    what,
    result: result ? 'Sent' : 'Not sent',
  });
  return result;
}

/** The sharing part of a turn, logged only when there was something to send or remove. */
export async function shareLogged(db: MirrorDB, now: number): Promise<void> {
  const current = await sharing(db);
  if (!current) return;
  if (current.stopping) {
    await logged(db, 'Remove shared hours', () => stopSharing(db, sharedServer));
  } else if (await monthToShare(db, now)) {
    await logged(db, 'Monthly hours per activity, shared', async () =>
      Boolean(await shareTurn(db, sharedServer, now)),
    );
  }
}

/** Switches sharing off and asks Reveal to remove what was shared, logging the request. */
export async function stopSharingLogged(db: MirrorDB): Promise<boolean> {
  const current = await sharing(db);
  if (!current) return true;
  if (!mayHoldHours(current)) return stopSharing(db, sharedServer);
  return Boolean(await logged(db, 'Remove shared hours', () => stopSharing(db, sharedServer)));
}
