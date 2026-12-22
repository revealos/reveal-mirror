// The other place in Mirror that makes a network request, with requests.ts beside it. It runs only
// for a Mirror that is part of a practice: once a day, when the person asks to add now, and when
// the owner gives the practice a new code or closes it. What it sends is the practice id, a write
// token made from the practice key, the month, and the month sealed with the key, which the
// server cannot open.
// scripts/check-network.mjs fails the build if a network API appears in any other file.
import type { MirrorDB } from '../db.ts';
import type { PracticeTransport, ReadResult, WriteResult } from '../practice.ts';
import { addToLog } from './requests.ts';

export const PRACTICE_URL = 'https://api.revealos.com/mirror/v1/practice';
const TIMEOUT_MS = 15_000;

async function call(body: Record<string, unknown>): Promise<{ status: number; json: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(PRACTICE_URL, {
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
