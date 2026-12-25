// One of the three places in Mirror that make a network request, with practice.ts and sodium.ts
// beside it. This one runs when a person presses Send on a request form, and at no other time.
// scripts/check-network.mjs fails the build if a network API appears in any other file, and the
// extension's content security policy allows only the addresses they use.
import type { MirrorDB } from '../db.ts';

export const REQUESTS_URL = 'https://api.revealos.com/mirror/v1/requests';
const TIMEOUT_MS = 15_000;
const LOG_KEY = 'requestLog';
const LOG_DAYS = 90;

export type RequestKind = 'review' | 'setup' | 'question';
export type RequestMode = 'video' | 'callback' | 'email';

/** Exactly what is sent. Nothing is added to it on the way. */
export interface RequestBody {
  schema: 'mirror-request/1';
  kind: RequestKind;
  mode: RequestMode;
  /** Where in Mirror the person asked, such as "help-page". */
  source: string;
  name: string;
  email?: string;
  phone?: string;
  bestTime?: string;
  practice?: string;
  role?: string;
  teamSize?: string;
  topics?: string[];
  message?: string;
  /** The separate, unticked box for occasional research emails. */
  research: boolean;
  mirrorVersion: string;
}

export interface LogEntry {
  at: number;
  host: string;
  what: string;
  result: 'Sent' | 'Not sent' | 'Read' | 'Not read' | 'Started';
}

export async function requestLog(db: MirrorDB, now = Date.now()): Promise<LogEntry[]> {
  const value = (await db.get('meta', LOG_KEY)) as LogEntry[] | undefined;
  const cutoff = now - LOG_DAYS * 86_400_000;
  return (value ?? []).filter((e) => e.at >= cutoff).sort((a, b) => b.at - a.at);
}

/** Removes entries too old to be shown, for a Mirror that makes no further requests. */
export async function pruneLog(db: MirrorDB, now = Date.now()): Promise<void> {
  const stored = (await db.get('meta', LOG_KEY)) as LogEntry[] | undefined;
  const kept = await requestLog(db, now);
  if (stored && kept.length < stored.length) await db.put('meta', kept, LOG_KEY);
}

/** Adds an entry, or takes the place of the one made when the same thing began. */
export async function addToLog(db: MirrorDB, entry: LogEntry): Promise<void> {
  const others = (await requestLog(db, entry.at)).filter(
    (e) => e.at !== entry.at || e.host !== entry.host,
  );
  await db.put('meta', [entry, ...others], LOG_KEY);
}

/** Sends one request and adds it to the log shown in Settings. True when Reveal received it. */
export async function sendRequest(db: MirrorDB, body: RequestBody, what: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let ok = false;
  try {
    const response = await fetch(REQUESTS_URL, {
      method: 'POST',
      // Plain text keeps this a simple request with no preflight; the body is JSON.
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(body),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    ok = response.ok;
  } catch {
    ok = false;
  } finally {
    clearTimeout(timer);
  }
  await addToLog(db, {
    at: Date.now(),
    host: new URL(REQUESTS_URL).host,
    what,
    result: ok ? 'Sent' : 'Not sent',
  });
  return ok;
}
