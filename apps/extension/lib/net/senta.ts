// Reads one saved client list from a practice's own Senta, with a key the practice made in Senta
// and typed in. There is a single request, a GET, and nothing about the practice's work is sent. It
// runs when the owner presses a button and at no other time.
//
// The key itself can do more than read, because Senta describes no key that cannot. Mirror has no
// code that asks Senta for anything but this list.
//
// Checked against Senta's published API description, version 1.6
// (api.swaggerhub.com/apis/senta/Senta/1.6, read on 25 December 2026).

/** How every address asked begins, as the browser is told in the security policy. */
export const SENTA_API = 'https://*.senta.co/api/clients/';

const TIMEOUT_MS = 60_000;
const MAX_TEXT = 40_000_000;

export type SentaFault =
  /** Senta gives the same answer for a wrong key and for a practice address it does not know. */
  | 'key'
  | 'busy'
  | 'offline'
  /** The list was not found, or the answer was not in the form Senta describes. */
  | 'changed'
  | 'stopped';

export class SentaError extends Error {
  constructor(readonly fault: SentaFault) {
    super(fault);
  }
}

/** A saved list: the practice's part of the address, and the list's own code. */
export interface SentaList {
  practice: string;
  view: string;
}

const PRACTICE = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** Lists begin with "v" and clients with "c". The two are asked for in the same way. */
const VIEW = /^v[a-z0-9]{3,63}$/i;

export const isSentaList = (l: SentaList) => PRACTICE.test(l.practice) && VIEW.test(l.view);

/** Reads the address of a client list, as it is in the browser. Null for any other page. */
export function sentaList(address: string): SentaList | null {
  let url: URL;
  try {
    const text = address.trim();
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = /^([^.]+)\.senta\.co$/.exec(url.hostname);
  // The part after a hash is a path too in some of its pages.
  const path = /\/c\/l\/([^/?#]+)/.exec(`${url.pathname}${url.hash}`);
  const list = { practice: host?.[1] ?? '', view: path?.[1] ?? '' };
  return url.protocol === 'https:' && !url.port && !url.username && isSentaList(list) ? list : null;
}

/** The rows of the list, as Senta gives them. */
export async function readSentaList(
  list: SentaList,
  key: string,
  signal?: AbortSignal,
): Promise<unknown[]> {
  if (!isSentaList(list)) throw new SentaError('changed');
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), TIMEOUT_MS);
  const stop = () => limit.abort();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    if (signal?.aborted) throw new SentaError('stopped');
    const response = await fetch(SENTA_API.replaceAll('*', list.practice) + list.view, {
      method: 'GET',
      headers: { 'x-auth': key, Accept: 'application/json' },
      // Not as the person who is signed in to Senta in this browser.
      credentials: 'omit',
      cache: 'no-store',
      // The key goes to this address and to nowhere it might point to. An answer that points
      // elsewhere is not followed, and is told apart from a connection that failed.
      redirect: 'manual',
      referrerPolicy: 'no-referrer',
      signal: limit.signal,
    });
    if (response.status === 401 || response.status === 403) throw new SentaError('key');
    if (response.status === 429) throw new SentaError('busy');
    if (response.status === 502 || response.status === 503 || response.status === 504)
      throw new SentaError('offline');
    // Senta describes 500 as its answer to a list it does not know. One that points elsewhere, as
    // to a page for signing in, is not a success either.
    if (!response.ok) throw new SentaError('changed');
    const text = await response.text();
    if (text.length > MAX_TEXT) throw new SentaError('changed');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new SentaError('changed');
    }
    const docs = body && typeof body === 'object' ? (body as { docs?: unknown }).docs : null;
    if (!Array.isArray(docs)) throw new SentaError('changed');
    return docs;
  } catch (error) {
    if (signal?.aborted) throw new SentaError('stopped');
    if (error instanceof SentaError) throw error;
    throw new SentaError('offline');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}
