/**
 * Applications whose addresses do not say which client is open: document capture, reporting,
 * payroll and tax tools that a practice uses beside its ledgers. Each one's time counts towards
 * the area of work it is for, and its settings as settings. The client is not read from them; the
 * client last worked on is suggested instead, as for any page that shows none.
 */
import type { WorkflowId } from '../types.ts';
import type { AppGroup } from './groups.ts';
import type { PageLocation } from './xero.ts';

export interface HostTool {
  id: string;
  name: string;
  group: AppGroup;
  hosts: readonly string[];
  /** The area of work the application is for. */
  workflow: WorkflowId;
  /** Other names people know it by, for finding it in the list. */
  aliases?: readonly string[];
}

export const HOST_TOOLS = [
  { id: 'dext', name: 'Dext', group: 'documents', hosts: ['app.dext.com'], workflow: 'purchases' },
  {
    id: 'hubdoc',
    name: 'Hubdoc',
    group: 'documents',
    hosts: ['app.hubdoc.com'],
    workflow: 'purchases',
  },
  {
    id: 'autoentry',
    name: 'AutoEntry',
    group: 'documents',
    hosts: ['data.autoentry.com'],
    workflow: 'purchases',
  },
  {
    id: 'briefcase',
    name: 'Briefcase',
    group: 'documents',
    hosts: ['app.briefcase.so'],
    workflow: 'other',
  },
  {
    id: 'iris_elements',
    name: 'IRIS Elements',
    group: 'tax',
    hosts: ['elements.iris.co.uk'],
    workflow: 'other',
    aliases: ['Taxfiler'],
  },
  {
    id: 'staffology',
    name: 'Staffology',
    group: 'payroll',
    hosts: ['app.staffology.co.uk'],
    workflow: 'payroll',
  },
  {
    id: 'brightpay',
    name: 'BrightPay Connect',
    group: 'payroll',
    hosts: ['brightpay.cloud'],
    workflow: 'payroll',
  },
  {
    id: 'fathom',
    name: 'Fathom',
    group: 'reporting',
    hosts: ['app.fathomhq.com'],
    workflow: 'reporting',
  },
  {
    id: 'spotlight',
    name: 'Spotlight Reporting',
    group: 'reporting',
    hosts: ['go.spotlightreporting.com'],
    workflow: 'reporting',
  },
] as const satisfies readonly HostTool[];

export type HostToolId = (typeof HOST_TOOLS)[number]['id'];

/** Signing in, signing up or out: not work on anything. */
const ACCOUNT = /\/(?:sign[-_/]?(?:in|up|out)|log[-_]?(?:in|out)\d?|signups?)(?:\/|$)/i;

/** The application and area of work for a page on one of these tools, or null. */
export function classifyHostTool(
  loc: PageLocation,
): { id: HostToolId; orgCode: null; workflow: WorkflowId } | null {
  const host = loc.host.toLowerCase();
  const tool = (HOST_TOOLS as readonly HostTool[]).find((t) => t.hosts.includes(host)) as
    | (typeof HOST_TOOLS)[number]
    | undefined;
  if (!tool || ACCOUNT.test(loc.pathname)) return null;
  const settings = /\/settings\b/i.test(loc.pathname);
  return { id: tool.id, orgCode: null, workflow: settings ? 'settings' : tool.workflow };
}
