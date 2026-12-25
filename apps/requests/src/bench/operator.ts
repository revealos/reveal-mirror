// The operator's commands, run on the host beside the service. There is no other way to them.
//
//   node src/bench/operator.ts <command>     with BENCH_DIR as the service has it
//
// None of them prints what a practice sent.
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Cell } from './contract.ts';
import { type BenchStore, FILE, type Invited, openStore, Refused } from './store.ts';

export const USAGE = `invite                    make a place for one practice you have checked, and its invite
reissue <ref>             a new invite for the same practice; its old one and its figures go
remove <ref>              take a practice and its figures out
build <kind> <period>     make a release: peer 2027-01, or outcome 2027-H1
publish <id>              give a built release to everyone; each period only once
revoke <id>               take a published release back; the period stays empty
signals <period>          what practices' corrections agree on
audit                     what was done here, by day
prune                     remove what is past its last day`;

const invited = ({ ref, invite }: Invited) =>
  `Practice ${ref}. Keep who that is somewhere else.
Their invite, which works once and for 30 days:
${invite}`;

const cellLine = (c: Cell) =>
  [
    `  ${c.metric}  ${c.path.join(' > ')}  ${c.practices} practices  median ${c.median}`,
    ...(c.middle ? [`middle half ${c.middle[0]} to ${c.middle[1]}`] : []),
    ...(c.unusable === undefined ? [] : [`no usable result ${c.unusable}%`]),
  ].join('  ');

/** Carries out one command and returns what to print. */
export function operate(store: BenchStore, [command = '', ...given]: string[]): string {
  const [first = '', second = ''] = given;
  switch (command) {
    case 'invite':
      return invited(store.invite());
    case 'reissue':
      return invited(store.reissue(first));
    case 'remove':
      store.remove(first);
      return 'Removed, with everything it sent. Summaries already published do not change.';
    case 'build': {
      const { id, release, practices } = store.build(first, second);
      return [
        `Built ${id}: ${practices} practices contributed, ${release.cells.length} groups can be shown.`,
        ...release.cells.map(cellLine),
        `Nobody sees it until: publish ${id}`,
      ].join('\n');
    }
    case 'publish':
      store.publish(first);
      return `Published ${first}.`;
    case 'revoke':
      store.revoke(first);
      return `Revoked ${first}. Copies already read cannot be recalled.`;
    case 'signals': {
      const found = store.signals(first);
      return found.length === 0
        ? 'Nothing that 5 practices answered.'
        : found
            .map(
              (s) =>
                `${s.state}  ${s.family} (mapping ${s.mapping})  suggested ${s.suggested}, answered ${s.answer}  ${s.practices} practices, ${s.agreement}% agree`,
            )
            .join('\n');
    }
    case 'audit':
      return store
        .audit()
        .map((r) => `${r.day}  ${r.action}  ${r.count}  ${r.result}`)
        .join('\n');
    case 'prune':
      return `Removed ${store.prune()} rows.`;
    default:
      throw new Refused(USAGE);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.env.BENCH_DIR || './benchmarks';
  try {
    // An empty store made in the wrong folder would take invites the service never hears of.
    if (!existsSync(join(dir, FILE)))
      throw new Refused(
        'The service has not run in this folder. Set BENCH_DIR to the one it uses.',
      );
    const store = openStore(dir);
    try {
      console.log(operate(store, process.argv.slice(2)));
    } finally {
      store.close();
    }
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
