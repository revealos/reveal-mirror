#!/usr/bin/env node
// Runs the comparison service on this computer with made-up practices, from invitations to what
// everyone can read, and removes it all again. Every figure in it is made up.
//
//   node scripts/bench/demo.mjs                 prints each step, and takes a few seconds
//   node scripts/bench/demo.mjs --serve <port>  leaves the service running until it is stopped,
//                                               for trying Mirror against it in a browser
//
// With --serve the first line is JSON: the address, an unused invite, and the periods published.
// Then each line typed is either a day, such as 2027-02-10, which becomes the service's day, or
// one of the operator's commands, such as `build peer 2027-01`.
//
// The service works to a clock it is handed when it is started, and that is how the months pass
// here. It has no setting for it, and nothing here changes a rule.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  CONSENT_VERSION,
  relativeToGrid,
  toGrid,
  windowFor,
} from '../../apps/requests/src/bench/contract.ts';
import { operate } from '../../apps/requests/src/bench/operator.ts';
import { benchServer } from '../../apps/requests/src/bench/server.ts';
import { openStore } from '../../apps/requests/src/bench/store.ts';

const DAY = 86_400_000;
const root = mkdtempSync(join(tmpdir(), 'mirror-bench-demo-'));
const running = [];
const stopAll = async () => {
  for (const stop of running.splice(0)) await stop();
  rmSync(root, { recursive: true, force: true });
};

/** The same numbers on every run. */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A service of its own, on 127.0.0.1, with a clock the caller moves. */
async function service(name, port = 0) {
  const clock = { now: Date.now() };
  const now = () => clock.now;
  const store = openStore(join(root, name), now);
  // Every made-up practice calls from this one computer, so the limit on one address is raised.
  const limits = { perWindow: 10_000, windowMs: 600_000, perDay: 10_000 };
  const server = benchServer({ store, now, limits });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  running.push(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    store.close();
  });
  const url = `http://127.0.0.1:${server.address().port}/mirror/v1/benchmarks`;
  const call = async (body) => {
    const response = await fetch(`${url}/contribute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=UTF-8',
        Origin: `chrome-extension://${'a'.repeat(32)}`,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${body.op}: ${response.status} ${await response.text()}`);
  };
  return {
    url,
    clock,
    store,
    call,
    operate: (line) => operate(store, line.split(' ')),
    releases: async () => (await (await fetch(`${url}/releases`)).json()).releases,
  };
}

/** Enrols a number of made-up practices. Each can then send, and leave. */
async function enrol(at, count) {
  const practices = [];
  for (let i = 0; i < count; i++) {
    const token = `made-up-${i}-`.padEnd(43, 'x');
    await at.call({ op: 'join', invite: at.store.invite().invite, token });
    let n = 0;
    practices.push({
      put: (purpose, period, body) =>
        at.call({ op: 'put', token, n: ++n, consent: CONSENT_VERSION, purpose, period, body }),
      leave: () => at.call({ op: 'leave', token }),
    });
  }
  return practices;
}

const name = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
/** The latest month and half-year whose figures are no longer taken. */
function latestClosed(now) {
  const d = new Date(now);
  const back = (i) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
  const months = Array.from({ length: 12 }, (_, i) => back(i + 1));
  const closed = (period) => windowFor(period).to <= now;
  return {
    peer: months.map(name).find(closed),
    outcome: months
      .filter((m) => m.getUTCMonth() % 6 === 5)
      .map((m) => `${m.getUTCFullYear()}-H${m.getUTCMonth() === 5 ? 1 : 2}`)
      .find(closed),
  };
}

/** Sixty made-up practices, and what each sends as the months pass. Ends at `now`. */
async function sixty(at, now, say) {
  const random = seeded(60);
  const about = (middle, spread) => middle + (random() + random() - 1) * spread;
  const { peer, outcome } = latestClosed(now);

  at.clock.now =
    Date.parse(`${outcome.slice(0, 4)}-${outcome.endsWith('1') ? '01' : '07'}-01`) - DAY;
  const practices = await enrol(at, 60);
  say('60 made-up practices joined over HTTP, each with its own invite.');

  const traits = (i) => ({
    mix: i < 50 ? 'both' : 'bookkeeping',
    size: i % 5 < 3 ? '2-5' : '6-15',
    volume: i < 50 ? 'under_500' : '500-2000',
    capture: i % 2 ? 'dext' : 'hubdoc',
  });
  const send = {
    outcome: (p) =>
      p.put('outcome', outcome, {
        v: 1,
        change: 'request_cadence',
        metric: 'chasing_share@1',
        mix: 'both',
        ...(random() < 0.15
          ? { relative: null, why: 'coverage' }
          : { relative: relativeToGrid(about(-10, 40)) }),
      }),
    peer: async (p, i) => {
      const figure = (id, middle, spread) => [id, toGrid(id, about(middle, spread))];
      await p.put('peer', peer, {
        v: 1,
        traits: traits(i),
        values: Object.fromEntries([
          figure('chasing_share@1', 10, 8),
          figure('reconciliation_share@1', 25, 12),
          figure('repeat_visits_per_client@1', 3, 2),
          figure('minutes_per_client@1', 240, 180),
          figure('document_minutes_per_client@1', 90, 90),
        ]),
      });
      if (i < 8)
        await p.put('correction', peer, {
          v: 1,
          rows: [
            {
              provider: 'xero',
              family: 'xero_files',
              mapping: 1,
              suggested: 'other',
              confirmed: i ? 'purchases' : 'sales',
              band: 'none',
              reason: 'wrong',
              n: 3 + i,
            },
          ],
        });
    },
  };
  const parts = [
    ['outcome', outcome],
    ['peer', peer],
  ].sort((a, b) => windowFor(a[1]).from - windowFor(b[1]).from);
  for (const [kind, period] of parts) {
    at.clock.now = Math.max(at.clock.now, windowFor(period).from + DAY);
    for (const [i, p] of practices.entries()) await send[kind](p, i);
  }
  at.clock.now = now;
  for (const [kind, period] of parts) {
    say(`\n${at.operate(`build ${kind} ${period}`)}`);
    say(at.operate(`publish ${kind}-${period}`));
  }
  say(`\nWhat corrections agree on, seen only by the operator:\n${at.operate(`signals ${peer}`)}`);
  return { peer, outcome };
}

/** One group of practices, up to the point where its release has been built. */
async function group(count) {
  const at = await service(`group-${count}`);
  at.clock.now = Date.parse('2026-12-31');
  const practices = await enrol(at, count);
  at.clock.now = windowFor('2027-01').from;
  for (const [i, p] of practices.entries())
    await p.put('peer', '2027-01', {
      v: 1,
      traits: { mix: 'both', size: '2-5' },
      values: { 'chasing_share@1': 5 + 2.5 * (i % 5) },
    });
  at.clock.now = windowFor('2027-01').to;
  const { release } = at.store.build('peer', '2027-01');
  return { at, practices, cell: release.cells[0] };
}

async function demo() {
  console.log(
    'Every practice and every figure below is made up. None describes a real practice.\n',
  );
  // A fixed day, so that each run prints the same.
  await sixty(await service('sixty'), Date.parse('2027-02-20'), console.log);

  console.log('\nHow many practices a figure needs:');
  for (const count of [19, 20, 49, 50]) {
    const { at, practices, cell } = await group(count);
    const middle = cell?.middle ? `middle half ${cell.middle.join(' to ')}` : 'no middle half';
    console.log(
      `  ${count} practices: ${cell ? `median ${cell.median}, ${middle}` : 'nothing shown'}`,
    );
    if (count !== 20) continue;
    await practices[0].leave();
    try {
      at.operate('publish peer-2027-01');
      throw new Error('published after a practice left');
    } catch (error) {
      console.log(`    one leaves before it is published: "${error.message}"`);
    }
    const again = at.store.build('peer', '2027-01');
    console.log(
      `    built again from ${again.practices}: ${again.release.cells.length ? 'still shown' : 'nothing shown'}`,
    );
  }
}

async function serve(port) {
  const at = await service('serve', port);
  const said = [];
  const periods = await sixty(at, Date.now(), (line) => said.push(line));
  const { invite } = at.store.invite();
  console.log(JSON.stringify({ url: at.url, invite, ...periods, madeUp: true }));
  console.log(said.join('\n'));
  createInterface({ input: process.stdin }).on('line', (line) => {
    const day = Date.parse(line);
    try {
      if (/^\d{4}-\d{2}-\d{2}$/.test(line) && day) {
        at.clock.now = day + DAY / 2;
        console.log(`It is ${line}.`);
      } else console.log(at.operate(line.trim()));
    } catch (error) {
      console.log(error.message);
    }
  });
}

for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => stopAll().then(() => process.exit(0)));

const [option, port] = process.argv.slice(2);
try {
  if (option === '--serve') await serve(Number(port) || 0);
  else {
    await demo();
    await stopAll();
  }
} catch (error) {
  console.error(error);
  await stopAll();
  process.exitCode = 1;
}
