// Hours per activity that a practice owner chose to share with Reveal: one set of figures per
// month, for the practice as a whole. There are no clients, names, people or practice keys in
// them. Each sharer is known only by a random id and a token hash, so a month can be replaced and
// everything removed when the owner stops sharing.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ID = /^[A-Za-z0-9_-]{22}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** The activities Mirror measures. Anything else is refused. */
export const ACTIVITIES = new Set([
  'bank_reconciliation',
  'transactions',
  'sales',
  'purchases',
  'reporting',
  'tax',
  'payroll',
  'contacts',
  'settings',
  'filing',
  'practice',
  'compliance',
  'communication',
  'documents',
  'other',
  'finding_invoices',
  'chasing_documents',
  'correcting_errors',
  'review',
  'client_contact',
  'unspecified',
]);
const MAX_HOURS = 10_000;

export type SharedCall =
  | { op: 'put'; share: string; token: string; month: string; hours: Record<string, number> }
  | { op: 'remove'; share: string; token: string };

/** The call, or null when anything about it is not as Mirror sends it. */
export function checkSharedCall(value: unknown): SharedCall | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const allowed: Record<string, string[]> = {
    put: ['op', 'share', 'token', 'month', 'hours'],
    remove: ['op', 'share', 'token'],
  };
  const fields = typeof v.op === 'string' ? allowed[v.op] : undefined;
  if (!fields || Object.keys(v).some((k) => !fields.includes(k))) return null;
  if (typeof v.share !== 'string' || !ID.test(v.share)) return null;
  if (typeof v.token !== 'string' || !TOKEN.test(v.token)) return null;
  if (v.op === 'remove') return v as SharedCall;
  if (typeof v.month !== 'string' || !MONTH.test(v.month)) return null;
  const hours = v.hours;
  if (!hours || typeof hours !== 'object' || Array.isArray(hours)) return null;
  for (const [activity, value] of Object.entries(hours)) {
    if (!ACTIVITIES.has(activity)) return null;
    if (typeof value !== 'number' || !(value > 0) || value > MAX_HOURS) return null;
    if (Math.round(value * 10) !== value * 10) return null;
  }
  return v as SharedCall;
}

export interface SharedStore {
  handle(call: SharedCall, now?: Date): Promise<{ status: 200 | 403; body: object }>;
  /** Every kept month as rows. Sharers are numbered for this export only. */
  all(): Promise<{ sharer: number; month: string; activity: string; hours: number }[]>;
  /** Removes months not replaced for longer than the retention period. */
  prune(now?: Date): Promise<number>;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function sharedStore(dir: string, retentionDays: number): SharedStore {
  const root = join(dir, 'shared');
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };
  const readJson = async <T>(path: string): Promise<T | null> => {
    try {
      return JSON.parse(await readFile(path, 'utf8')) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  };
  const writeJson = async (path: string, value: unknown) => {
    const tmp = `${path}.tmp`;
    await writeFile(tmp, JSON.stringify(value), { mode: 0o600 });
    await rename(tmp, path);
  };
  const folders = async () => {
    try {
      return await readdir(root);
    } catch {
      return [];
    }
  };

  return {
    handle: (call) =>
      serial(async () => {
        const folder = join(root, call.share);
        const meta = await readJson<{ token: string }>(join(folder, 'share.json'));
        if (meta && meta.token !== hash(call.token))
          return { status: 403 as const, body: { error: 'token' } };
        if (call.op === 'remove') {
          await rm(folder, { recursive: true, force: true });
          return { status: 200 as const, body: { ok: true } };
        }
        await mkdir(folder, { recursive: true });
        if (!meta) await writeJson(join(folder, 'share.json'), { token: hash(call.token) });
        await writeJson(join(folder, `${call.month}.json`), { hours: call.hours });
        return { status: 200 as const, body: { ok: true } };
      }),

    all: () =>
      serial(async () => {
        const rows: { sharer: number; month: string; activity: string; hours: number }[] = [];
        let sharer = 0;
        for (const id of (await folders()).sort(() => Math.random() - 0.5)) {
          sharer++;
          for (const name of (await readdir(join(root, id))).sort()) {
            if (!/^\d{4}-\d{2}\.json$/.test(name)) continue;
            const month = await readJson<{ hours: Record<string, number> }>(join(root, id, name));
            for (const [activity, hours] of Object.entries(month?.hours ?? {})) {
              rows.push({ sharer, month: name.slice(0, 7), activity, hours });
            }
          }
        }
        return rows;
      }),

    prune: (now = new Date()) =>
      serial(async () => {
        const cutoff = now.getTime() - retentionDays * 86_400_000;
        let removed = 0;
        for (const id of await folders()) {
          const folder = join(root, id);
          let kept = 0;
          for (const name of await readdir(folder)) {
            if (name === 'share.json') continue;
            if ((await stat(join(folder, name))).mtimeMs < cutoff) {
              await rm(join(folder, name), { force: true });
              removed++;
            } else kept++;
          }
          const meta = await stat(join(folder, 'share.json')).catch(() => null);
          if (kept === 0 && (meta === null || meta.mtimeMs < cutoff)) {
            await rm(folder, { recursive: true, force: true });
          }
        }
        return removed;
      }),
  };
}

export function sharedCsv(
  rows: { sharer: number; month: string; activity: string; hours: number }[],
): string {
  return [
    'sharer,month,activity,hours',
    ...rows.map((r) => `${r.sharer},${r.month},${r.activity},${r.hours}`),
  ].join('\r\n');
}
