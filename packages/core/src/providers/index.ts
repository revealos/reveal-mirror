import type { ProviderId, WorkflowId } from '../types.ts';
import { isAccountPage } from './account.ts';
import { classifyHostTool, HOST_TOOLS } from './byhost.ts';
import { COMPANIES_HOUSE_HOSTS, classifyCompaniesHouse } from './companieshouse.ts';
import { classifyFreeAgent, FREEAGENT_ORIGINS } from './freeagent.ts';
import { APP_GROUPS, type AppGroup } from './groups.ts';
import {
  classifyIgnition,
  classifyKarbon,
  classifySenta,
  classifyXpm,
  IGNITION_HOSTS,
  KARBON_ORIGINS,
  SENTA_ORIGINS,
  XPM_HOSTS,
} from './practicetools.ts';
import { classifyQuickBooks, QUICKBOOKS_HOSTS } from './quickbooks.ts';
import { classifySage, SAGE_HOSTS } from './sage.ts';
import { classifyXero, type PageLocation, XERO_HOSTS } from './xero.ts';

/** What Mirror takes from one page address: which application, which business, which task. */
export interface ProviderPage {
  provider: ProviderId;
  /** The business's identifier from the address, if it carries one. Hash before keeping. */
  orgCode: string | null;
  workflow: WorkflowId;
}

/** An application Mirror can measure, and the sites the user is asked to allow for it. */
export interface Provider {
  id: ProviderId;
  name: string;
  /** The kind of application, for grouping the list people choose from. */
  group: AppGroup;
  /** Other names people know it by, for finding it in the list. */
  aliases?: readonly string[];
  /** Match patterns for the browser's permission prompt; one application may need several. */
  origins: readonly string[];
  classify(loc: PageLocation): Omit<ProviderPage, 'provider'> | null;
}

/**
 * Kinds of application whose pages smart mode may read when the address does not say the task.
 * Email, files, payments, sales platforms, government services and identity checks are never
 * read: their pages are about people and money, and their task is set by the kind of application.
 */
export const SMART_GROUPS: ReadonlySet<AppGroup> = new Set([
  'accounting',
  'capture',
  'practice',
  'tax',
  'review',
  'payroll',
  'reporting',
  'engagement',
  'ecommerce',
  'time',
]);

/**
 * Whether smart mode may read an application's pages. This is a list of kinds it may read, not of
 * kinds it may not: a kind of application added later is never read until it is listed here.
 */
export function smartModeMayRead(provider: Provider): boolean {
  return SMART_GROUPS.has(provider.group);
}

const hostOrigins = (hosts: readonly string[]) => hosts.map((host) => `https://${host}/*`);

/** Signing in or up to an application is not work in it, whichever application it is. */
const atWork =
  (classify: Provider['classify']): Provider['classify'] =>
  (loc) =>
    isAccountPage(loc) ? null : classify(loc);

/** Every application Mirror can measure. */
const LISTED: readonly Provider[] = [
  {
    id: 'xero',
    name: 'Xero',
    group: 'accounting',
    origins: hostOrigins(XERO_HOSTS),
    classify: atWork(classifyXero),
  },
  {
    id: 'quickbooks',
    name: 'QuickBooks',
    group: 'accounting',
    origins: hostOrigins(QUICKBOOKS_HOSTS),
    classify: atWork(classifyQuickBooks),
  },
  {
    id: 'sage',
    name: 'Sage',
    group: 'accounting',
    aliases: ['Sage Accounting', 'Sage Payroll'],
    origins: hostOrigins(SAGE_HOSTS),
    classify: atWork(classifySage),
  },
  {
    id: 'freeagent',
    name: 'FreeAgent',
    group: 'accounting',
    origins: FREEAGENT_ORIGINS,
    classify: atWork(classifyFreeAgent),
  },
  {
    id: 'companies_house',
    name: 'Companies House',
    group: 'government',
    origins: hostOrigins(COMPANIES_HOUSE_HOSTS),
    classify: atWork(classifyCompaniesHouse),
  },
  {
    id: 'xpm',
    name: 'Xero Practice Manager',
    group: 'practice',
    aliases: ['XPM', 'Xero Practice Hub'],
    origins: hostOrigins(XPM_HOSTS),
    classify: atWork(classifyXpm),
  },
  {
    id: 'karbon',
    name: 'Karbon',
    group: 'practice',
    origins: KARBON_ORIGINS,
    classify: atWork(classifyKarbon),
  },
  {
    id: 'senta',
    name: 'IRIS Senta',
    group: 'practice',
    aliases: ['Senta'],
    origins: SENTA_ORIGINS,
    classify: atWork(classifySenta),
  },
  {
    id: 'ignition',
    name: 'Ignition',
    group: 'engagement',
    origins: hostOrigins(IGNITION_HOSTS),
    classify: atWork(classifyIgnition),
  },
  ...HOST_TOOLS.map(
    (tool): Provider => ({
      id: tool.id,
      name: tool.name,
      group: tool.group,
      ...('aliases' in tool ? { aliases: tool.aliases } : {}),
      origins: hostOrigins(tool.hosts),
      classify: (loc) => {
        const page = classifyHostTool(loc);
        return page?.id === tool.id ? { orgCode: page.orgCode, workflow: page.workflow } : null;
      },
    }),
  ),
];

/** Every application Mirror can measure, grouped by kind, in the order they are offered. */
export const PROVIDERS: readonly Provider[] = APP_GROUPS.flatMap((group) =>
  LISTED.filter((p) => p.group === group),
);

/** The application, business and task for a page address, or null when Mirror does not measure it. */
export function classifyPage(loc: PageLocation): ProviderPage | null {
  for (const provider of PROVIDERS) {
    const page = provider.classify(loc);
    if (page) return { provider: provider.id, ...page };
  }
  return null;
}

/** The provider entry for an id. */
export function providerById(id: ProviderId): Provider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
