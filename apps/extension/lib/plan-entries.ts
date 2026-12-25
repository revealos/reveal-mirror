import { type FeePart, livePlan, stillCovers } from '@mirror/core';
import { activityLabel } from './activities.ts';
import { addFact, allFacts, type MirrorDB } from './db.ts';
import { clientText, hoursText, money, serviceText } from './explore.ts';
import type { ProfitMonth } from './profit.ts';
import { nameOf } from './report.ts';
import { WORKFLOW_LABELS } from './summary.ts';

export interface PlanEntry {
  id: string;
  text: string;
}

const monthName = (key: string) =>
  new Date(`${key}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** What the person has said about fees, services and clients, latest first, to read or undo. */
export async function planEntries(db: MirrorDB, month: ProfitMonth): Promise<PlanEntry[]> {
  const records = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c]));
  const who = (key: string | null) => {
    if (key === null) return 'Every client';
    if (month.names.has(key)) return clientText(month, key);
    const c = nameOf(key, records);
    return c.label ?? c.name;
  };
  const part = (p: FeePart) =>
    `${serviceText(month, p.service)} ${'pence' in p ? money(p.pence) : `${p.share / 100}%`}`;
  const plan = livePlan(await allFacts(db));
  return (
    plan
      // What was given for two entries together says nothing once they are apart again.
      .filter((f) => stillCovers(plan, f))
      .map((f): PlanEntry | null => {
        switch (f.kind) {
          case 'fee':
            return {
              id: f.id,
              text: `${who(f.orgKey)}: ${f.feePence === null ? 'no fee' : `fee of ${money(f.feePence)} a month`} from ${monthName(f.from)}`,
            };
          case 'rate':
            return {
              id: f.id,
              text: `Staff time: ${f.ratePence === null ? 'no cost' : `${money(f.ratePence)} an hour`} from ${monthName(f.from)}`,
            };
          case 'fee-split':
            return {
              id: f.id,
              text: `${who(f.orgKey)}: ${f.parts ? `fee split as ${f.parts.map(part).join(', ')}` : 'fee not split'} from ${monthName(f.from)}`,
            };
          case 'service': {
            const what = [
              f.ms === null ? null : hoursText(f.ms),
              f.workflow === null
                ? null
                : (WORKFLOW_LABELS[f.workflow] ?? f.workflow).toLowerCase(),
              f.activity === null ? null : activityLabel(f.activity).toLowerCase(),
            ].filter((x) => x !== null);
            return {
              id: f.id,
              text: `${who(f.orgKey)}: ${what.length ? what.join(' of ') : 'time without a service'} counts as ${f.service === null ? 'no service' : serviceText(month, f.service).toLowerCase()}${f.from === null ? '' : f.from === f.to ? ` in ${monthName(f.from)}` : ` from ${monthName(f.from)}`}`,
            };
          }
          case 'link':
            return {
              id: f.id,
              text: `${who(f.orgKey)} counts as part of ${who(f.to)}${f.fees === 'added' ? ', with their fees added together' : ''}`,
            };
          case 'service-name':
            return null;
          default:
            return null;
        }
      })
      .filter((e) => e !== null)
      .reverse()
  );
}

/**
 * Counts two entries as one client, under the one Mirror met first. Either their fees are added
 * up, or one of them counts, once.
 */
export async function linkClients(
  db: MirrorDB,
  a: string,
  b: string,
  fees: 'one' | 'two',
): Promise<void> {
  const refs = new Map((await db.getAll('clients')).map((c) => [c.orgKey, c.ref]));
  const [to, orgKey] = (refs.get(a) ?? 0) <= (refs.get(b) ?? 0) ? [a, b] : [b, a];
  await addFact(db, {
    kind: 'link',
    id: crypto.randomUUID(),
    ts: Date.now(),
    orgKey,
    to,
    ...(fees === 'two' ? { fees: 'added' as const } : {}),
  });
}
