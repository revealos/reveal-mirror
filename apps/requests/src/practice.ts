// Practice totals: one sealed month per practice, overwritten in place. The service cannot open
// them. It keeps, per practice, a hash of the write token, each month's version and sealed text,
// and when the practice was closed. There are no device ids, names or past versions.
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ID = /^[A-Za-z0-9_-]{22}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const SEALED = /^[A-Za-z0-9_-]{24,200000}$/;

export type PracticeCall =
  | { op: 'read'; practice: string; token: string; month: string }
  | {
      op: 'write';
      practice: string;
      token: string;
      month: string;
      version: number;
      ciphertext: string;
    }
  | { op: 'close'; practice: string; token: string };

/** The call, or null when anything about it is not as Mirror sends it. */
export function checkPracticeCall(value: unknown): PracticeCall | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const allowed: Record<string, string[]> = {
    read: ['op', 'practice', 'token', 'month'],
    write: ['op', 'practice', 'token', 'month', 'version', 'ciphertext'],
    close: ['op', 'practice', 'token'],
  };
  const fields = typeof v.op === 'string' ? allowed[v.op] : undefined;
  if (!fields || Object.keys(v).some((k) => !fields.includes(k))) return null;
  if (typeof v.practice !== 'string' || !ID.test(v.practice)) return null;
  if (typeof v.token !== 'string' || !TOKEN.test(v.token)) return null;
  if (v.op === 'close') return v as PracticeCall;
  if (typeof v.month !== 'string' || !MONTH.test(v.month)) return null;
  if (v.op === 'read') return v as PracticeCall;
  if (!Number.isInteger(v.version) || (v.version as number) < 0 || (v.version as number) > 1e9) {
    return null;
  }
  if (typeof v.ciphertext !== 'string' || !SEALED.test(v.ciphertext)) return null;
  return v as PracticeCall;
}

export type PracticeAnswer =
  | { status: 200; body: { version: number; ciphertext?: string | null } }
  | { status: 403 | 409 | 410; body: { error: string; version?: number } };

interface Month {
  version: number;
  ciphertext: string;
}

export interface PracticeStore {
  handle(call: PracticeCall, now?: Date): Promise<PracticeAnswer>;
  /** Removes months and closed practices untouched for longer than the retention period. */
  prune(now?: Date): Promise<number>;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function practiceStore(dir: string, retentionDays: number): PracticeStore {
  const root = join(dir, 'practice');
  // One call at a time, so a version check and its write cannot interleave with another.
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

  return {
    handle: (call) =>
      serial(async (): Promise<PracticeAnswer> => {
        const folder = join(root, call.practice);
        const meta = await readJson<{ token: string; closed?: string }>(
          join(folder, 'practice.json'),
        );
        if (meta && meta.token !== hash(call.token))
          return { status: 403, body: { error: 'token' } };
        if (meta?.closed) return { status: 410, body: { error: 'closed' } };

        if (call.op === 'close') {
          await rm(folder, { recursive: true, force: true });
          await mkdir(folder, { recursive: true });
          await writeJson(join(folder, 'practice.json'), {
            token: hash(call.token),
            closed: new Date().toISOString(),
          });
          return { status: 200, body: { version: 0 } };
        }

        const file = join(folder, `${call.month}.json`);
        const month = await readJson<Month>(file);
        if (call.op === 'read') {
          return {
            status: 200,
            body: { version: month?.version ?? 0, ciphertext: month?.ciphertext ?? null },
          };
        }
        const current = month?.version ?? 0;
        if (call.version !== current)
          return { status: 409, body: { error: 'version', version: current } };
        await mkdir(folder, { recursive: true });
        if (!meta) await writeJson(join(folder, 'practice.json'), { token: hash(call.token) });
        await writeJson(file, { version: current + 1, ciphertext: call.ciphertext });
        return { status: 200, body: { version: current + 1 } };
      }),

    prune: (now = new Date()) =>
      serial(async () => {
        const cutoff = now.getTime() - retentionDays * 86_400_000;
        let removed = 0;
        let practices: string[];
        try {
          practices = await readdir(root);
        } catch {
          return 0;
        }
        for (const id of practices) {
          const folder = join(root, id);
          const files = await readdir(folder);
          let kept = 0;
          for (const name of files) {
            if (name === 'practice.json') continue;
            if ((await stat(join(folder, name))).mtimeMs < cutoff) {
              await rm(join(folder, name), { force: true });
              removed++;
            } else kept++;
          }
          const meta = await stat(join(folder, 'practice.json')).catch(() => null);
          if (kept === 0 && (meta === null || meta.mtimeMs < cutoff)) {
            await rm(folder, { recursive: true, force: true });
          }
        }
        return removed;
      }),
  };
}
