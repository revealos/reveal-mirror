// What the comparison service keeps, in one SQLite file. A practice is a reference with no name
// beside it, contributions are the rounded figures in contract.ts, and everything is dated by day.
// The operator's commands open the same file from another process, so every write is a transaction.
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import {
  type Call,
  CONSENT_VERSION,
  type CorrectionBody,
  checkRelease,
  isPeriod,
  type OutcomeBody,
  openPeriod,
  type PeerBody,
  type Purpose,
  RELEASE_RULES,
  type Release,
  type ReleaseKind,
  windowFor,
} from './contract.ts';
import { outcomeCells, peerCells } from './release.ts';
import { type Signal, signals } from './signals.ts';

export const FILE = 'benchmarks.sqlite';

/** Days a contribution is kept after the end of its period. */
const KEEP: Record<Purpose, number> = { peer: 120, outcome: 400, correction: 400 };
/** Days an invite can be used. */
const INVITE_DAYS = 30;
/** Days a practice that left or went quiet, and the record of what an operator did, are kept. */
const PAST_DAYS = 400;
/** Releases of each kind given to readers. */
const LATEST = 6;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS practices (
  ref TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('invited', 'active', 'left')),
  since TEXT NOT NULL,      -- the day it came to be in this state
  invite TEXT UNIQUE,       -- a hash
  token TEXT UNIQUE,        -- a hash
  n INTEGER NOT NULL DEFAULT 0,
  last TEXT,                -- a hash of the last call
  seen TEXT                 -- the day of the last call
) STRICT;
CREATE TABLE IF NOT EXISTS contributions (
  practice TEXT NOT NULL REFERENCES practices (ref),
  purpose TEXT NOT NULL,
  period TEXT NOT NULL,
  slot TEXT NOT NULL,       -- the kind of change for outcomes, otherwise empty
  body TEXT NOT NULL,
  expires TEXT NOT NULL,    -- the last day it is kept
  PRIMARY KEY (practice, purpose, period, slot)
) STRICT;
CREATE TABLE IF NOT EXISTS releases (
  kind TEXT NOT NULL,
  period TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('built', 'published', 'revoked')),
  body TEXT NOT NULL,
  PRIMARY KEY (kind, period)
) STRICT;
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  action TEXT NOT NULL,
  count INTEGER NOT NULL,
  result TEXT NOT NULL
) STRICT;
`;

export type Answer =
  | { status: 200; body: { ok: true } }
  | { status: 403; body: { error: 'invite' | 'token' } }
  | { status: 409; body: { error: 'old' | 'consent' | 'window' | 'early' } };

/** Why an operator's command was not carried out, in words for the operator. */
export class Refused extends Error {}

export interface Invited {
  ref: string;
  invite: string;
}
export interface Built {
  id: string;
  release: Release;
  /** Practices that contributed to the period, whether or not any group could be published. */
  practices: number;
}
export interface AuditRow {
  day: string;
  action: string;
  count: number;
  result: string;
}

export interface BenchStore {
  handle(call: Call): Answer;
  /** The latest published releases, newest first. */
  releases(): Release[];
  invite(): Invited;
  reissue(ref: string): Invited;
  remove(ref: string): void;
  build(kind: string, period: string): Built;
  publish(id: string): void;
  revoke(id: string): void;
  signals(period: string): Signal[];
  audit(): AuditRow[];
  /** Removes what is past its last day. Returns how many rows went. */
  prune(): number;
  close(): void;
}

interface Practice {
  ref: string;
  state: 'invited' | 'active' | 'left';
  since: string;
  token: string | null;
  n: number;
  last: string | null;
}

// Invites and tokens are 256 random bits, so a plain hash of one cannot be turned back.
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const addDays = (day: string, days: number) => dayOf(Date.parse(day) + days * 86_400_000);
const firstDay = (period: string) =>
  period.includes('H')
    ? `${period.slice(0, 4)}-${period.endsWith('1') ? '01' : '07'}-01`
    : `${period}-01`;
/** The day before the month its window is in. */
const lastDay = (period: string) => addDays(`${dayOf(windowFor(period).from).slice(0, 7)}-01`, -1);

/** Opens the store in a folder, making an empty one where there is none. */
export function openStore(dir: string, now: () => number = Date.now): BenchStore {
  for (const name of ['requests.jsonl', 'practice'])
    if (existsSync(join(dir, name)))
      throw new Refused('This folder belongs to the requests service. Give this one its own.');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, FILE));
  chmodSync(join(dir, FILE), 0o600);
  db.exec('PRAGMA busy_timeout = 5000');
  // What is removed is overwritten in the file, not only marked as free.
  db.exec('PRAGMA secure_delete = ON');
  db.exec(SCHEMA);

  const today = () => dayOf(now());
  const run = (sql: string, ...values: SQLInputValue[]) =>
    Number(db.prepare(sql).run(...values).changes);
  const one = <T>(sql: string, ...values: SQLInputValue[]) =>
    db.prepare(sql).get(...values) as T | undefined;
  const all = <T>(sql: string, ...values: SQLInputValue[]) => db.prepare(sql).all(...values) as T[];

  const write = <T>(task: () => T): T => {
    // Taken for writing from the start, so nothing read in it can change before it is used.
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = task();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  };
  /** An operator's action, noted whether or not it worked. `count` says how much it touched. */
  const act = <T>(action: string, task: () => { result: T; count: number }): T => {
    const note = (count: number, result: string) =>
      run(
        'INSERT INTO audit (day, action, count, result) VALUES (?, ?, ?, ?)',
        today(),
        action,
        count,
        result,
      );
    try {
      return write(() => {
        const { result, count } = task();
        note(count, 'ok');
        return result;
      });
    } catch (error) {
      write(() => note(0, error instanceof Refused ? 'refused' : 'failed'));
      throw error;
    }
  };

  /** Puts a practice in a new state with nothing kept from before. Returns how many rows went. */
  const restart = (ref: string, state: 'invited' | 'left', invite: string | null) => {
    run(
      'UPDATE practices SET state = ?, since = ?, invite = ?, token = NULL, n = 0, last = NULL WHERE ref = ?',
      state,
      today(),
      invite && hash(invite),
      ref,
    );
    return run('DELETE FROM contributions WHERE practice = ?', ref);
  };
  const known = (ref: string) => {
    if (!one('SELECT ref FROM practices WHERE ref = ?', ref))
      throw new Refused('No practice has that reference.');
  };

  const ok: Answer = { status: 200, body: { ok: true } };
  const no = (error: 'invite' | 'token' | 'old' | 'consent' | 'window' | 'early') =>
    ({ status: error === 'invite' || error === 'token' ? 403 : 409, body: { error } }) as Answer;

  const join_ = (invite: string, token: string): Answer => {
    const practice = one<Practice>('SELECT * FROM practices WHERE invite = ?', hash(invite));
    if (!practice) return no('invite');
    // The same Mirror asking again, because it never heard the answer.
    if (practice.token === hash(token)) return ok;
    if (practice.token || addDays(practice.since, INVITE_DAYS) < today()) return no('invite');
    // One Mirror holds one place, or a practice given two invites would count twice.
    if (one('SELECT ref FROM practices WHERE token = ?', hash(token))) return no('invite');
    run(
      "UPDATE practices SET state = 'active', since = ?, seen = ?, token = ? WHERE ref = ?",
      today(),
      today(),
      hash(token),
      practice.ref,
    );
    return ok;
  };

  const handle = (call: Call): Answer => {
    if (call.op === 'join') return join_(call.invite, call.token);
    const practice = one<Practice>('SELECT * FROM practices WHERE token = ?', hash(call.token));
    if (call.op === 'leave') {
      // A token not known here has left already, which is what was asked for.
      if (practice) restart(practice.ref, 'left', null);
      else if (call.invite) {
        const waiting = one<Practice>(
          "SELECT * FROM practices WHERE invite = ? AND state = 'invited'",
          hash(call.invite),
        );
        if (waiting) restart(waiting.ref, 'left', null);
      }
      return ok;
    }
    if (!practice) return no('token');
    // The token is part of what is hashed, so the figures cannot be guessed from it.
    const last = hash(JSON.stringify(call));
    if (call.n === practice.n && last === practice.last) return ok;
    if (call.n <= practice.n) return no('old');
    if (call.op === 'put') {
      if (call.consent !== CONSENT_VERSION) return no('consent');
      if (call.period !== openPeriod(call.purpose, now())) return no('window');
      if (firstDay(call.period) <= practice.since) return no('early');
      run(
        'INSERT OR REPLACE INTO contributions VALUES (?, ?, ?, ?, ?, ?)',
        practice.ref,
        call.purpose,
        call.period,
        call.purpose === 'outcome' ? call.body.change : '',
        JSON.stringify(call.body),
        addDays(lastDay(call.period), KEEP[call.purpose]),
      );
    } else {
      run(
        `DELETE FROM contributions WHERE practice = ? AND purpose = ?
          AND (? = '' OR period = ?) AND (? = '' OR slot = ?)`,
        practice.ref,
        call.purpose,
        call.period ?? '',
        call.period ?? '',
        call.change ?? '',
        call.change ?? '',
      );
    }
    run(
      'UPDATE practices SET n = ?, last = ?, seen = ? WHERE ref = ?',
      call.n,
      last,
      today(),
      practice.ref,
    );
    return ok;
  };

  const rows = <T>(purpose: Purpose, period: string) =>
    all<{ practice: string; body: string }>(
      'SELECT practice, body FROM contributions WHERE purpose = ? AND period = ? ORDER BY practice, slot',
      purpose,
      period,
    ).map((r) => ({ practice: r.practice, body: JSON.parse(r.body) as T }));

  const makeRelease = (kind: ReleaseKind, period: string, built: string): Built => {
    const given = rows<PeerBody | OutcomeBody>(kind, period);
    const bodies = given.map((r) => r.body);
    const release = checkRelease({
      v: 1,
      kind,
      period,
      built,
      rules: { ...RELEASE_RULES },
      cells:
        kind === 'peer' ? peerCells(bodies as PeerBody[]) : outcomeCells(bodies as OutcomeBody[]),
    });
    if (!release) throw new Error('the release made is not one that could be read');
    return {
      id: `${kind}-${period}`,
      release,
      practices: new Set(given.map((r) => r.practice)).size,
    };
  };
  const releaseAt = (id: string) => {
    const [kind = '', period = ''] = [id.slice(0, id.indexOf('-')), id.slice(id.indexOf('-') + 1)];
    const row = one<{ kind: ReleaseKind; period: string; state: string; body: string }>(
      'SELECT * FROM releases WHERE kind = ? AND period = ?',
      kind,
      period,
    );
    if (!row) throw new Refused('No release has that name. Build it first.');
    return row;
  };
  const setRelease = (kind: string, period: string, state: string, body: string) =>
    run('INSERT OR REPLACE INTO releases VALUES (?, ?, ?, ?)', kind, period, state, body);

  const newInvite = () => randomBytes(32).toString('base64url');

  return {
    handle: (call) => write(() => handle(call)),

    releases: () =>
      (['peer', 'outcome'] as const).flatMap((kind) =>
        all<{ body: string }>(
          "SELECT body FROM releases WHERE state = 'published' AND kind = ? ORDER BY period DESC LIMIT ?",
          kind,
          LATEST,
        ).map((r) => JSON.parse(r.body) as Release),
      ),

    invite: () =>
      act('invite', () => {
        const [ref, invite] = [randomBytes(4).toString('hex'), newInvite()];
        run(
          "INSERT INTO practices (ref, state, since, invite) VALUES (?, 'invited', ?, ?)",
          ref,
          today(),
          hash(invite),
        );
        return { result: { ref, invite }, count: 1 };
      }),
    reissue: (ref) =>
      act('reissue', () => {
        known(ref);
        const invite = newInvite();
        return { count: restart(ref, 'invited', invite), result: { ref, invite } };
      }),
    remove: (ref) =>
      act('remove', () => {
        known(ref);
        return { count: restart(ref, 'left', null), result: undefined };
      }),

    build: (kind, period) =>
      act('build', () => {
        if ((kind !== 'peer' && kind !== 'outcome') || !isPeriod(kind, period))
          throw new Refused('Say peer and a month, or outcome and a half-year such as 2027-H1.');
        if (now() < windowFor(period).to)
          throw new Refused(`Figures for ${period} are taken until ${lastDayOfWindow(period)}.`);
        const state = one<{ state: string }>(
          'SELECT state FROM releases WHERE kind = ? AND period = ?',
          kind,
          period,
        )?.state;
        // A second version of a period would show what changed between the two.
        if (state === 'published' || state === 'revoked')
          throw new Refused(`${period} was ${state} already. A period is published once.`);
        const built = makeRelease(kind, period, today());
        setRelease(kind, period, 'built', JSON.stringify(built.release));
        return { result: built, count: built.release.cells.length };
      }),
    publish: (id) =>
      act('publish', () => {
        const row = releaseAt(id);
        if (row.state !== 'built') throw new Refused(`This release was ${row.state} already.`);
        const { built, cells } = JSON.parse(row.body) as Release;
        const again = makeRelease(row.kind, row.period, built);
        if (JSON.stringify(again.release) !== row.body)
          throw new Refused('A practice has left since this was built. Build it again.');
        setRelease(row.kind, row.period, 'published', row.body);
        return { result: undefined, count: cells.length };
      }),
    revoke: (id) =>
      act('revoke', () => {
        const row = releaseAt(id);
        if (row.state !== 'published') throw new Refused('Only a published release is revoked.');
        // The period stays, empty, so that it is never published again.
        setRelease(row.kind, row.period, 'revoked', '');
        return { result: undefined, count: 1 };
      }),

    signals: (period) =>
      act('signals', () => {
        if (!isPeriod('correction', period)) throw new Refused('Say a month, such as 2027-01.');
        const at = (p: string) => rows<CorrectionBody>('correction', p).map((r) => r.body);
        const before = addDays(firstDay(period), -1).slice(0, 7);
        const result = signals(at(period), at(before));
        return { result, count: result.length };
      }),
    audit: () => all<AuditRow>('SELECT day, action, count, result FROM audit ORDER BY id'),

    prune: () =>
      write(() => {
        const day = today();
        const past = addDays(day, -PAST_DAYS);
        const unused = all<{ ref: string }>(
          "SELECT ref FROM practices WHERE state = 'invited' AND since < ?",
          addDays(day, -INVITE_DAYS),
        );
        for (const { ref } of unused) restart(ref, 'left', null);
        const count =
          unused.length +
          run('DELETE FROM contributions WHERE expires < ?', day) +
          run("DELETE FROM practices WHERE state = 'left' AND since < ?", past) +
          // One not heard from for longer than anything it sent is kept has nothing here.
          run("DELETE FROM practices WHERE state = 'active' AND seen < ?", past) +
          run('DELETE FROM audit WHERE day < ?', past);
        if (count > 0)
          run(
            "INSERT INTO audit (day, action, count, result) VALUES (?, 'prune', ?, 'ok')",
            day,
            count,
          );
        return count;
      }),
    close: () => db.close(),
  };
}

const lastDayOfWindow = (period: string) => dayOf(windowFor(period).to - 1);
