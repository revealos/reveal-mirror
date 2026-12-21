/**
 * Applications whose addresses do not say which client is open: document capture, reporting,
 * payroll and tax tools that a practice uses beside its ledgers. Each one's time counts towards
 * the area of work it is for, and its settings as settings. The client is not read from them; the
 * client last worked on is suggested instead, as for any page that shows none.
 */
import type { ProviderId, WorkflowId } from '../types.ts';
import type { PageLocation } from './xero.ts';

export interface HostTool {
  id: ProviderId;
  name: string;
  hosts: readonly string[];
  /** The area of work the application is for. */
  workflow: WorkflowId;
}

export const HOST_TOOLS: readonly HostTool[] = [
  { id: 'dext', name: 'Dext', hosts: ['app.dext.com'], workflow: 'purchases' },
  { id: 'hubdoc', name: 'Hubdoc', hosts: ['app.hubdoc.com'], workflow: 'purchases' },
  { id: 'autoentry', name: 'AutoEntry', hosts: ['data.autoentry.com'], workflow: 'purchases' },
  { id: 'fathom', name: 'Fathom', hosts: ['app.fathomhq.com'], workflow: 'reporting' },
  {
    id: 'spotlight',
    name: 'Spotlight Reporting',
    hosts: ['go.spotlightreporting.com'],
    workflow: 'reporting',
  },
  { id: 'staffology', name: 'Staffology', hosts: ['app.staffology.co.uk'], workflow: 'payroll' },
  { id: 'brightpay', name: 'BrightPay Connect', hosts: ['brightpay.cloud'], workflow: 'payroll' },
  { id: 'iris_elements', name: 'IRIS Elements', hosts: ['elements.iris.co.uk'], workflow: 'other' },
  { id: 'briefcase', name: 'Briefcase', hosts: ['app.briefcase.so'], workflow: 'other' },
];

/** Signing in, signing up or out: not work on anything. */
const ACCOUNT = /\/(?:sign[-_/]?(?:in|up|out)|log[-_]?(?:in|out)\d?|signups?)(?:\/|$)/i;

/** The application and area of work for a page on one of these tools, or null. */
export function classifyHostTool(
  loc: PageLocation,
): { id: ProviderId; orgCode: null; workflow: WorkflowId } | null {
  const host = loc.host.toLowerCase();
  const tool = HOST_TOOLS.find((t) => t.hosts.includes(host));
  if (!tool || ACCOUNT.test(loc.pathname)) return null;
  const settings = /\/settings\b/i.test(loc.pathname);
  return { id: tool.id, orgCode: null, workflow: settings ? 'settings' : tool.workflow };
}
