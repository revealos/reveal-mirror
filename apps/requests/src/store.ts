// Keeps received requests in one file, a JSON object per line, and removes each once it is older
// than the retention period. Nothing else about the sender is kept: no address, browser or
// cookie.
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MirrorRequest } from './validate.ts';

export interface StoredRequest extends MirrorRequest {
  id: string;
  receivedAt: string;
}

export interface Store {
  add(request: MirrorRequest, now?: Date): Promise<StoredRequest>;
  all(): Promise<StoredRequest[]>;
  /** Removes requests older than the retention period. Returns how many were removed. */
  prune(now?: Date): Promise<number>;
}

export function fileStore(dir: string, retentionDays: number): Store {
  const file = join(dir, 'requests.jsonl');
  // Writes go one at a time so lines never interleave with a prune.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  const read = async (): Promise<StoredRequest[]> => {
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    return text
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as StoredRequest);
  };

  return {
    add: (request, now = new Date()) =>
      serial(async () => {
        await mkdir(dir, { recursive: true });
        const stored: StoredRequest = {
          id: randomUUID(),
          receivedAt: now.toISOString(),
          ...request,
        };
        await appendFile(file, `${JSON.stringify(stored)}\n`, { mode: 0o600 });
        return stored;
      }),
    all: () => serial(read),
    prune: (now = new Date()) =>
      serial(async () => {
        const cutoff = now.getTime() - retentionDays * 86_400_000;
        const rows = await read();
        const kept = rows.filter((r) => Date.parse(r.receivedAt) >= cutoff);
        if (kept.length === rows.length) return 0;
        const tmp = `${file}.tmp`;
        await writeFile(tmp, kept.map((r) => `${JSON.stringify(r)}\n`).join(''), { mode: 0o600 });
        await rename(tmp, file);
        return rows.length - kept.length;
      }),
  };
}

const COLUMNS: (keyof StoredRequest)[] = [
  'receivedAt',
  'kind',
  'mode',
  'name',
  'email',
  'phone',
  'bestTime',
  'practice',
  'role',
  'teamSize',
  'topics',
  'message',
  'research',
  'source',
  'mirrorVersion',
  'id',
];

/** A spreadsheet-safe CSV of the requests, newest first. */
export function toCsv(rows: StoredRequest[]): string {
  const cell = (value: unknown): string => {
    let text = Array.isArray(value) ? value.join('; ') : value === undefined ? '' : String(value);
    // A leading formula character would make a spreadsheet run the cell as a formula.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const sorted = [...rows].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  return [COLUMNS.join(','), ...sorted.map((r) => COLUMNS.map((c) => cell(r[c])).join(','))]
    .map((line) => `${line}\r\n`)
    .join('');
}
