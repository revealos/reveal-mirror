import {
  classifyPage,
  type FamilyId,
  familyOf,
  type MappingList,
  mappedTask,
  type Observation,
  type PageRecord,
  type ProviderId,
  RECORD_VERSION,
  recordFromPage,
  type TaskSource,
  type WorkflowId,
} from '@mirror/core';

export type ContextObservation = Extract<Observation, { kind: 'context' }>;

export interface ResolvedPage {
  provider: ProviderId;
  /** Raw organisation code from the address, if any. Hash it before keeping it anywhere. */
  urlCode: string | null;
  workflow: WorkflowId;
  /** The record open, if it is a published kind. Hash its code before keeping it anywhere. */
  record: PageRecord | null;
  /** The kind of page, when the address gives no task and Mirror knows the kind. */
  family?: FamilyId;
}

/**
 * Splits a tab address into the few parts Mirror uses and classifies it. The address itself is
 * dropped here and never stored.
 */
export function resolvePage(address: string | undefined): ResolvedPage | null {
  if (!address) return null;
  const m = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?/i.exec(address);
  if (!m) return null;
  const loc = { host: m[1] ?? '', pathname: m[2] || '/', search: m[3] ?? '', hash: m[4] ?? '' };
  const page = classifyPage(loc);
  if (!page) return null;
  const family = page.workflow === 'other' ? familyOf(page.provider, loc) : null;
  return {
    provider: page.provider,
    urlCode: page.orgCode,
    workflow: page.workflow,
    record: recordFromPage(page.provider, loc),
    ...(family ? { family } : {}),
  };
}

/** The task an approved mapping gives a page that nothing else gave one, or null. */
export const taskByMapping = (
  page: ResolvedPage | null,
  mappings?: MappingList,
): WorkflowId | null =>
  page?.workflow === 'other' && page.family ? mappedTask(page.family, mappings) : null;

/** Where the task came from, and which model recognised it when it was smart mode. */
export interface TaskOrigin {
  source: TaskSource;
  model?: string;
}

/**
 * Builds the context observation for a tab. The organisation comes from the address when it
 * carries one; otherwise from the key the page reported; otherwise it is left unknown.
 */
export function contextObservation(
  ts: number,
  tabId: number,
  page: ResolvedPage | null,
  urlKey: string | null,
  pageKey: string | null,
  task: TaskOrigin = { source: 'none' },
  recordKey: string | null = null,
): ContextObservation {
  const origin = {
    v: RECORD_VERSION,
    taskSource: page ? task.source : ('none' as const),
    ...(page && task.source === 'model' && task.model ? { model: task.model } : {}),
  };
  if (!page) {
    return {
      kind: 'context',
      ts,
      tabId,
      provider: null,
      orgKey: null,
      workflow: 'other',
      source: 'none',
      ...origin,
    };
  }
  const orgKey = urlKey ?? pageKey;
  return {
    kind: 'context',
    ts,
    tabId,
    provider: page.provider,
    orgKey,
    workflow: page.workflow,
    source: urlKey ? 'url' : pageKey ? 'page' : 'none',
    ...origin,
    ...(page.record && recordKey ? { record: { type: page.record.type, key: recordKey } } : {}),
    ...(page.family ? { family: page.family } : {}),
  };
}

/** How far back a page's answer about itself may be dated. A page slower than this has a gap. */
const MAX_ANSWER_MS = 60_000;

/**
 * Dates what a page answered about itself. It is asked after its address is known, so the answer
 * was already true `since` the page opened. It only fills in the `last` record for the tab, when
 * that left the client or the task open on the same application. A site not allowed until now, or
 * another client named before it, is not the page's to speak for: then the answer counts from now.
 */
export function datedAnswer(
  answer: ContextObservation,
  since: number | undefined,
  last: ContextObservation | undefined,
  notBefore = 0,
): ContextObservation {
  if (since === undefined || !last || !Number.isFinite(since)) return answer;
  if (last.provider === null || last.provider !== answer.provider) return answer;
  // Never the same moment as a record that names someone else: only one of them could count.
  if (last.orgKey !== null && last.orgKey !== answer.orgKey) {
    return { ...answer, ts: Math.max(answer.ts, last.ts + 1) };
  }
  const from = Math.max(Math.round(since), last.ts, notBefore, answer.ts - MAX_ANSWER_MS);
  return { ...answer, ts: Math.min(answer.ts, from) };
}
