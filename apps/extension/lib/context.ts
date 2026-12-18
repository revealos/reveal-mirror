import { classifyXero, type Observation, type ProviderId, type WorkflowId } from '@mirror/core';

export type ContextObservation = Extract<Observation, { kind: 'context' }>;

export interface ResolvedPage {
  provider: ProviderId;
  /** Raw organisation code from the address, if any. Hash it before keeping it anywhere. */
  urlCode: string | null;
  workflow: WorkflowId;
}

/**
 * Splits a tab address into the few parts Mirror uses and classifies it. The address itself is
 * dropped here and never stored.
 */
export function resolvePage(address: string | undefined): ResolvedPage | null {
  if (!address) return null;
  const m = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(address);
  if (!m) return null;
  const xero = classifyXero({ host: m[1] ?? '', pathname: m[2] || '/', search: m[3] ?? '' });
  if (xero) return { provider: 'xero', urlCode: xero.orgCode, workflow: xero.workflow };
  return null;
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
): ContextObservation {
  if (!page) {
    return {
      kind: 'context',
      ts,
      tabId,
      provider: null,
      orgKey: null,
      workflow: 'other',
      source: 'none',
    };
  }
  if (urlKey) {
    return {
      kind: 'context',
      ts,
      tabId,
      provider: page.provider,
      orgKey: urlKey,
      workflow: page.workflow,
      source: 'url',
    };
  }
  if (pageKey) {
    return {
      kind: 'context',
      ts,
      tabId,
      provider: page.provider,
      orgKey: pageKey,
      workflow: page.workflow,
      source: 'page',
    };
  }
  return {
    kind: 'context',
    ts,
    tabId,
    provider: page.provider,
    orgKey: null,
    workflow: page.workflow,
    source: 'none',
  };
}
