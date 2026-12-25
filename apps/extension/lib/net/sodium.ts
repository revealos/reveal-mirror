// Reads a practice's own client list from Sodium, with a key the owner made in Sodium and typed in.
// It only ever asks to read: every request is a GET to one of the four addresses below, and nothing
// about the practice is sent. It runs when the owner presses a button and at no other time.
//
// Checked against Sodium's published API description (sodiumhq.com/swagger.json, read on
// 24 December 2026) and its guide at sodiumhq.com/docs/api/guides/authentication.
export const SODIUM_API = 'https://api.sodiumhq.com/tenants';

const PAGE = 50;
const TIMEOUT_MS = 20_000;
/** Sodium allows a person 200 requests a minute and 10 at once, across everything they use. */
const A_MINUTE = 180;
const AT_ONCE = 6;
const TRIES = 4;
/** How often a list that moves is read before what was found is used. */
const READINGS = 3;
const LONGEST_WAIT_MS = 60_000;
/** With this many addresses in a row not reached, it is the connection and not one of them. */
const LOST_AFTER = 3;
/** With this many in a row that Sodium fails to answer, it is Sodium and not one client. */
const FAILED_AFTER = 12;
/** With this many company numbers in a row not answered, the rest are not asked for. */
const NUMBERS_FAILED_AFTER = 5;

export type SodiumFault =
  /** The key is wrong, or was deleted in Sodium. */
  | 'key'
  /** The key's role may not see this. */
  | 'permission'
  /** Sodium asked for fewer requests for longer than is worth waiting. */
  | 'busy'
  | 'offline'
  /** The answer was not in the form Sodium describes. */
  | 'changed'
  | 'stopped';

export class SodiumError extends Error {
  constructor(
    readonly fault: SodiumFault,
    /** Nothing more will be asked, so the reading is over and not only this answer. */
    readonly final = !['offline', 'changed'].includes(fault),
  ) {
    super(fault);
  }
}

/** `steady` is false when the list kept changing as it was read, so that something may be missing. */
export interface Listed {
  items: unknown[];
  steady: boolean;
}

export interface SodiumReader {
  practices(): Promise<unknown[]>;
  /** Active clients. With `billed`, only those with an active service. */
  clients(practice: string, billed: boolean): Promise<Listed>;
  services(practice: string, client: string): Promise<Listed>;
  business(practice: string, client: string): Promise<unknown>;
  requests(): number;
}

interface Options {
  signal?: AbortSignal;
  /** Stand-ins for the clock, for tests. */
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}

const part = (code: string) => {
  // A code is one step of the address, whatever is in it.
  if (!code || /^\.+$/.test(code)) throw new SodiumError('changed');
  return encodeURIComponent(code);
};

/** What an item of a list is known by. */
const codeOf = (item: unknown): string => {
  const code = item && typeof item === 'object' ? (item as { code?: unknown }).code : undefined;
  return typeof code === 'string' && code ? code : JSON.stringify(item);
};

export function sodiumReader(key: string, options: Options = {}): SodiumReader {
  const {
    signal,
    wait = (ms) => new Promise<void>((done) => setTimeout(done, ms)),
    now = Date.now,
  } = options;
  const started: number[] = [];
  let running = 0;
  let total = 0;
  let pausedUntil = 0;
  /** Addresses that have failed since anything was last answered. */
  const lost = new Set<string>();
  /** The same, for company numbers alone. A reading is worth having without them. */
  const numbersLost = new Set<string>();
  const enough = (numbers: boolean) => numbers && numbersLost.size >= NUMBERS_FAILED_AFTER;
  /** While nothing can be reached: when to try again, and how often that has been done. */
  let down: { until: number; wait: number; rounds: number } | null = null;
  /** Once Sodium has refused, cannot be reached or asks for a long wait, nothing more is asked. */
  let refused: SodiumError | null = null;
  const queue: (() => void)[] = [];

  const turn = async (numbers: boolean) => {
    while (running >= AT_ONCE) await new Promise<void>((go) => queue.push(go));
    running++;
    for (;;) {
      if (refused) throw refused;
      if (signal?.aborted) throw new SodiumError('stopped');
      if (enough(numbers)) throw new SodiumError('offline');
      const at = now();
      while (started.length && at - (started[0] as number) >= 60_000) started.shift();
      const full = started.length >= A_MINUTE ? (started[0] as number) + 60_000 - at : 0;
      const hold = Math.max(full, pausedUntil - at);
      if (hold <= 0) {
        started.push(at);
        return;
      }
      // Short waits, so that pressing Stop is not left unanswered.
      await wait(Math.min(hold, 1_000));
    }
  };
  const over = () => {
    running--;
    queue.shift()?.();
  };

  /** The connection holds up every request alike, so they wait for it together. */
  const unreachable = (url: string) => {
    const at = now();
    lost.add(url);
    if (!down) down = { until: at + 1_000, wait: 1_000, rounds: 1 };
    else if (at >= down.until) {
      const longer = down.wait * 2;
      down = { until: at + longer, wait: longer, rounds: down.rounds + 1 };
    }
    pausedUntil = Math.max(pausedUntil, down.until);
    if (down.rounds >= TRIES && lost.size >= LOST_AFTER)
      refused ??= new SodiumError('offline', true);
  };

  /** Waits before asking again, unless the reading ends first. */
  const pause = async (ms: number) => {
    for (let left = ms; left > 0; left -= 250) {
      if (signal?.aborted) throw new SodiumError('stopped');
      if (refused) throw refused;
      await wait(Math.min(left, 250));
    }
  };

  const once = async (
    url: string,
    numbers: boolean,
  ): Promise<{ body: unknown } | { again: number }> => {
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), TIMEOUT_MS);
    const stop = () => limit.abort();
    signal?.addEventListener('abort', stop, { once: true });
    try {
      total++;
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'x-api-key': key, Accept: 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
        // The key goes to this address and to nowhere it might point to.
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: limit.signal,
      });
      down = null;
      if (response.status < 500) (numbers ? numbersLost : lost).clear();
      if (response.status === 401 || response.status === 403) {
        refused = new SodiumError(response.status === 401 ? 'key' : 'permission');
        throw refused;
      }
      if (response.status === 429) {
        const seconds = Number(response.headers.get('Retry-After'));
        const ms = Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : 10_000;
        if (ms > LONGEST_WAIT_MS) {
          refused = new SodiumError('busy');
          throw refused;
        }
        pausedUntil = Math.max(pausedUntil, now() + ms);
        return { again: 0 };
      }
      if (response.status >= 500) {
        if (numbers) numbersLost.add(url);
        else lost.add(url);
        if (lost.size >= FAILED_AFTER) refused ??= new SodiumError('offline', true);
        return { again: 1_000 };
      }
      if (!response.ok) throw new SodiumError('changed');
      try {
        return { body: await response.json() };
      } catch {
        throw new SodiumError(limit.signal.aborted ? 'offline' : 'changed');
      }
    } catch (error) {
      if (signal?.aborted) throw new SodiumError('stopped');
      if (error instanceof SodiumError) throw error;
      unreachable(url);
      return { again: -1 };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  };

  const get = async (
    path: string,
    query: Record<string, string> = {},
    numbers = false,
  ): Promise<unknown> => {
    const search = new URLSearchParams(query).toString();
    const url = `${SODIUM_API}${path}${search ? `?${search}` : ''}`;
    let busy = false;
    for (let n = 0; n < TRIES; n++) {
      await turn(numbers).catch((error) => {
        over();
        throw error;
      });
      let answer: Awaited<ReturnType<typeof once>>;
      try {
        answer = await once(url, numbers);
      } finally {
        over();
      }
      if ('body' in answer) return answer.body;
      busy = answer.again === 0;
      if (answer.again > 0 && n < TRIES - 1) await pause(answer.again * 2 ** n);
    }
    if (busy) refused = new SodiumError('busy');
    throw refused ?? new SodiumError('offline');
  };

  /**
   * Every page of a list. Each page starts with the last item of the one before, which shows whether
   * the list moved in between: something could then have slipped past, so it is read again.
   */
  const list = async (path: string, query: Record<string, string>): Promise<Listed> => {
    const items = new Map<string, unknown>();
    for (let n = 0; n < READINGS; n++) if (await pass(path, query, items)) return all(items, true);
    return all(items, false);
  };
  const all = (items: Map<string, unknown>, steady: boolean): Listed => ({
    items: [...items.values()],
    steady,
  });
  const pass = async (
    path: string,
    query: Record<string, string>,
    items: Map<string, unknown>,
  ): Promise<boolean> => {
    let last: string | null = null;
    for (let read = 0; ; ) {
      const offset = Math.max(0, read - 1);
      const page = (await get(path, { ...query, offset: String(offset), limit: String(PAGE) })) as {
        data?: unknown;
        hasMore?: unknown;
      } | null;
      if (!page || typeof page !== 'object' || !(Array.isArray(page.data) || page.data === null))
        throw new SodiumError('changed');
      const keys = ((page.data ?? []) as unknown[]).map((item) => {
        const key = codeOf(item);
        items.set(key, item);
        return key;
      });
      if (last !== null && keys[0] !== last) return false;
      if (page.hasMore !== true) return true;
      // More was promised, so this page has to have something new in it.
      if (keys.length < (last === null ? 1 : 2) || items.size > 50_000)
        throw new SodiumError('changed');
      read = offset + keys.length;
      last = keys.at(-1) as string;
    }
  };

  return {
    practices: async () => {
      const all = await get('');
      if (!Array.isArray(all)) throw new SodiumError('changed');
      return all;
    },
    clients: async (practice, billed) =>
      list(`/${part(practice)}/clients`, {
        status: 'Active',
        ...(billed ? { serviceStatus: 'Active' } : {}),
      }),
    services: async (practice, client) =>
      list(`/${part(practice)}/clients/${part(client)}/services/clientbillableservice`, {
        status: 'Active',
      }),
    business: async (practice, client) =>
      get(`/${part(practice)}/clients/${part(client)}/businessdetails`, {}, true),
    requests: () => total,
  };
}
