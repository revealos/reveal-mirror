import { type FamilyId, LEDGERS, TASK_ANSWERS, type TaskAnswer } from '../bench/contract.ts';
import { familyOf } from '../providers/families.ts';
import { classifyPage } from '../providers/index.ts';
import { type MappedTask, type MappingList, mappedTask } from '../providers/mappings.ts';

/**
 * Tries a proposed mapping before anyone may add it. That practices agreed only says where to look:
 * a mapping passes on labelled pages it was not made from, and must break nothing that is right now.
 * Smart mode is not run here, so these are the answers of addresses and mappings alone.
 */

/** A page with what it was for, as a person labelled it. */
export interface LabelledAddress {
  id: string;
  host: string;
  pathname: string;
  search?: string;
  /** What the page was for. `other` when none of the tasks fits. */
  task: TaskAnswer;
  /** The client's code in the address, or null when there is none. */
  client: string | null;
  /** Pages that nearly repeat each other share a group, such as one account's. */
  group: string;
  /** The day it was collected: "2026-12-19". */
  on: string;
  pages: 'real' | 'made-up';
  /** Must never stop being right. */
  protected?: true;
}

export interface Candidate {
  family: FamilyId;
  task: MappedTask;
  /** Pages up to this day were looked at to propose it. Only later ones can test it. */
  madeFrom: string;
}

export interface Score {
  /** `xero`, or `xero purchases`. */
  of: string;
  pages: number;
  /** Pages given a task, or given this one. */
  answered: number;
  /** Of those, how many rightly. */
  right: number;
  /** Pages that were for the task, whether or not they were answered. */
  wanted: number;
  /** Null when nothing was answered, or nothing was wanted. */
  precision: number | null;
  recall: number | null;
  /** The part of `pages` given any task, and how many were left without one. */
  coverage: number | null;
  abstained: number;
  wrongClient: number;
}

export interface GateResult {
  passes: boolean;
  /** Why not, in words. */
  refused: string[];
  /** Pages the current build gets wrong or leaves open, that the mapping would put right. */
  fixes: string[];
  /** Pages it gets right now and would not after. */
  breaks: string[];
  /** The accounts whose pages of the kind tested it, and those with every such page right. */
  tried: number;
  right: number;
  before: Score[];
  after: Score[];
}

/** Accounts with later pages of the kind it must be tried on, and the part it must get right. */
export const LEAST_TRIED = 5;
export const LEAST_RIGHT = 0.9;

export interface Answer {
  task: TaskAnswer;
  client: string | null;
}

/** What the address says, and the kind of page when it gives no task. */
function read(page: LabelledAddress) {
  const loc = { host: page.host, pathname: page.pathname, search: page.search ?? '' };
  const seen = classifyPage(loc);
  return { seen, family: seen?.workflow === 'other' ? familyOf(seen.provider, loc) : null };
}
const kindOf = (page: LabelledAddress): FamilyId | null => read(page).family;

/** What a build with these mappings says of a page. */
export function answerFor(page: LabelledAddress, list: MappingList): Answer {
  const { seen, family } = read(page);
  const known = TASK_ANSWERS.find((t) => t === seen?.workflow) ?? 'other';
  return { task: (family && mappedTask(family, list)) ?? known, client: seen?.orgCode ?? null };
}

/**
 * Pages a candidate may be judged on. For its own kind of page these came later than the ones it was
 * made from, and from a group none of those was in, so a near copy of an example proves nothing.
 * Every page of another kind counts, as none of them had a part in it.
 */
export function heldOut(
  pages: readonly LabelledAddress[],
  { family, madeFrom }: Candidate,
): LabelledAddress[] {
  const own = pages.filter((p) => kindOf(p) === family);
  const seen = new Set(own.filter((p) => p.on <= madeFrom).map((p) => p.group));
  const kept = new Set(own.filter((p) => p.on > madeFrom && !seen.has(p.group)));
  return pages.filter((p) => kindOf(p) !== family || kept.has(p));
}

function score(
  of: string,
  pages: readonly LabelledAddress[],
  list: MappingList,
  task: TaskAnswer | null,
): Score {
  const said = pages.map((p) => ({ p, ...answerFor(p, list) }));
  const named = said.filter((s) => (task ? s.task === task : s.task !== 'other'));
  const wanted = said.filter((s) => (task ? s.p.task === task : s.p.task !== 'other'));
  // For one task, the pages that were for it. For an application, all of its pages.
  const about = task ? wanted : said;
  const right = named.filter((s) => s.task === s.p.task).length;
  const abstained = about.filter((s) => s.task === 'other').length;
  const share = (n: number, all: number) => (all > 0 ? n / all : null);
  return {
    of,
    pages: about.length,
    answered: named.length,
    right,
    wanted: wanted.length,
    precision: share(right, named.length),
    recall: share(right, wanted.length),
    coverage: share(about.length - abstained, about.length),
    abstained,
    wrongClient: named.filter((s) => s.client !== null && s.client !== s.p.client).length,
  };
}

/** For each application with pages here, and each of its tasks. */
export function scores(pages: readonly LabelledAddress[], list: MappingList): Score[] {
  return LEDGERS.flatMap((ledger) => {
    const own = pages.filter((p) => read(p).seen?.provider === ledger);
    if (own.length === 0) return [];
    const tasks = TASK_ANSWERS.filter((t) => t !== 'other').map((t) =>
      score(`${ledger} ${t}`, own, list, t),
    );
    return [score(ledger, own, list, null), ...tasks.filter((s) => s.answered > 0 || s.wanted > 0)];
  });
}

/** The list with the candidate in a new version, in use. The one it was made from is unchanged. */
export function promoted(
  list: MappingList,
  { family, task }: Candidate,
  validation: { pages: 'real' | 'made-up'; on: string; tried: number; right: number },
): MappingList {
  const now = list.sets.find((s) => s.version === list.current)?.mappings ?? [];
  const version = Math.max(...list.sets.map((s) => s.version)) + 1;
  const mappings = [...now.filter((m) => m.family !== family), { family, task, validation }];
  return { current: version, sets: [...list.sets, { version, mappings }] };
}

/**
 * Whether a candidate may be added to `list`. `real` is for the list Mirror ships: pages made up for
 * tests then count for nothing in its favour, though they can still show that it breaks something.
 */
export function gate(
  candidate: Candidate,
  list: MappingList,
  pages: readonly LabelledAddress[],
  { real }: { real: boolean },
): GateResult {
  const { family, task } = candidate;
  const judged = heldOut(pages, candidate);
  const next = promoted(list, candidate, { pages: 'made-up', on: '', tried: 0, right: 0 });
  const own = judged.filter((p) => kindOf(p) === family);
  const counted = real ? own.filter((p) => p.pages === 'real') : own;
  const rightIn = (l: MappingList) => (p: LabelledAddress) => answerFor(p, l).task === p.task;
  const [now, then] = [rightIn(list), rightIn(next)];
  // Pages of one account nearly repeat each other, so each account counts once.
  const tried = new Set(counted.map((p) => p.group)).size;
  const right = tried - new Set(counted.filter((p) => !then(p)).map((p) => p.group)).size;
  const fixes = judged.filter((p) => !now(p) && then(p));
  // Even a page it was made from may not be broken.
  const breaks = pages.filter((p) => now(p) && !then(p));
  const [before, after] = [scores(judged, list), scores(judged, next)];
  const wrongClients = (all: Score[]) => all.reduce((n, s) => n + s.wrongClient, 0);

  const refused: string[] = [];
  if (mappedTask(family, list) === task) refused.push('Mirror already says this.');
  if (real && own.length > 0 && counted.length === 0)
    refused.push('Only made-up pages support it. It needs real ones.');
  if (tried < LEAST_TRIED)
    refused.push(
      `Other accounts with later pages of its kind: ${tried}. It needs at least ${LEAST_TRIED}.`,
    );
  else if (right < LEAST_RIGHT * tried)
    refused.push(`Right on ${right} of ${tried} other accounts with later pages of its kind.`);
  if (fixes.length === 0) refused.push('No page Mirror gets wrong now would be put right.');
  const lost = breaks.filter((p) => p.protected);
  if (lost.length > 0) refused.push(`Breaks protected pages: ${lost.map((p) => p.id).join(', ')}.`);
  if (wrongClients(after) > wrongClients(before)) refused.push('Gives time to a wrong client.');
  for (const { of, precision } of after) {
    const was = before.find((b) => b.of === of)?.precision ?? 1;
    if (precision !== null && precision < was && precision < LEAST_RIGHT)
      refused.push(`Less often right for ${of}.`);
  }
  return {
    passes: refused.length === 0,
    refused,
    fixes: fixes.map((p) => p.id),
    breaks: breaks.map((p) => p.id),
    tried,
    right,
    before,
    after,
  };
}
