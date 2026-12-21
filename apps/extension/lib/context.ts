import {
  classifyPage,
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
  return {
    provider: page.provider,
    urlCode: page.orgCode,
    workflow: page.workflow,
    record: recordFromPage(page.provider, loc),
  };
}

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
  };
}
