/**
 * Practice-management applications: where a practice keeps its jobs, deadlines, proposals, time
 * and billing for each client. Work in them is the practice's own work about a client, so it
 * counts as practice work, apart from their settings.
 *
 * The address rules here come from each application's published help and developer pages. Where
 * those show a client in the address, it is read; anywhere else the client is left unknown.
 */
import type { WorkflowId } from '../types.ts';
import type { PageLocation } from './xero.ts';

export interface PracticeToolPage {
  orgCode: string | null;
  workflow: WorkflowId;
}

const task = (path: string): WorkflowId => (/\/settings\b/i.test(path) ? 'settings' : 'practice');

// ---- Ignition ----

export const IGNITION_HOSTS = ['go.ignitionapp.com'] as const;

/** Ignition: a client's pages are under `/clients/<number>`. */
export function classifyIgnition(loc: PageLocation): PracticeToolPage | null {
  if (loc.host.toLowerCase() !== 'go.ignitionapp.com') return null;
  const client = /^\/clients\/(\d{1,12})(?=\/|$)/.exec(loc.pathname)?.[1] ?? null;
  return { orgCode: client, workflow: task(loc.pathname) };
}

// ---- IRIS Senta ----

/** Each practice has its own Senta address, such as `yourpractice.senta.co`. */
export const SENTA_ORIGINS = ['https://*.senta.co/*'] as const;
const SENTA_HOST = /^([a-z0-9][a-z0-9-]{1,62})\.senta\.co$/;
const SENTA_SHARED = new Set(['www', 'app', 'api', 'help', 'support', 'status', 'blog']);

/** IRIS Senta: a client's record is at `/c/v/<id>` on the practice's own address. */
export function classifySenta(loc: PageLocation): PracticeToolPage | null {
  const practice = SENTA_HOST.exec(loc.host.toLowerCase())?.[1];
  if (!practice || SENTA_SHARED.has(practice)) return null;
  const client = /^\/c\/v\/([A-Za-z0-9]{6,40})(?=\/|$)/.exec(loc.pathname)?.[1];
  return { orgCode: client ? `${practice}:${client}` : null, workflow: task(loc.pathname) };
}

// ---- Xero Practice Manager ----

export const XPM_HOSTS = ['practicemanager.xero.com', 'app.practicemanager.xero.com'] as const;

/** Xero Practice Manager: a client's pages are under `/Client/<number>`. */
export function classifyXpm(loc: PageLocation): PracticeToolPage | null {
  if (!(XPM_HOSTS as readonly string[]).includes(loc.host.toLowerCase())) return null;
  const client = /^\/client\/(\d{1,12})(?=\/|$)/i.exec(loc.pathname)?.[1] ?? null;
  return { orgCode: client, workflow: task(loc.pathname) };
}

// ---- Karbon ----

/** Karbon runs on a regional address, such as `uk2.karbonhq.com`, or on `app2.karbonhq.com`. */
export const KARBON_ORIGINS = ['https://*.karbonhq.com/*'] as const;
const KARBON_HOST = /^(app2?|[a-z]{2}\d)\.karbonhq\.com$/;

/**
 * Karbon: the practice's key is the first part of the path and pages are routed after `#`, such
 * as `#/contacts/<key>` for a client.
 */
export function classifyKarbon(loc: PageLocation): PracticeToolPage | null {
  if (!KARBON_HOST.test(loc.host.toLowerCase())) return null;
  const practice = /^\/([A-Za-z0-9]{6,20})(?=\/|$)/.exec(loc.pathname)?.[1];
  const route = (loc.hash ?? '').replace(/^#/, '');
  const client = /^\/(?:contacts|organizations|clients)\/([A-Za-z0-9]{6,20})(?=\/|$|\?)/i.exec(
    route,
  )?.[1];
  return {
    orgCode: practice && client ? `${practice}:${client}` : null,
    workflow: task(route),
  };
}
