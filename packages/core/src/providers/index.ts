import type { ProviderId, WorkflowId } from '../types.ts';
import { classifyHostTool, HOST_TOOLS } from './byhost.ts';
import { COMPANIES_HOUSE_HOSTS, classifyCompaniesHouse } from './companieshouse.ts';
import { classifyFreeAgent, FREEAGENT_ORIGINS } from './freeagent.ts';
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
  /** Match patterns for the browser's permission prompt; one application may need several. */
  origins: readonly string[];
  classify(loc: PageLocation): Omit<ProviderPage, 'provider'> | null;
}

const hostOrigins = (hosts: readonly string[]) => hosts.map((host) => `https://${host}/*`);

/** Every application Mirror can measure, in the order they are offered. */
export const PROVIDERS: readonly Provider[] = [
  { id: 'xero', name: 'Xero', origins: hostOrigins(XERO_HOSTS), classify: classifyXero },
  {
    id: 'quickbooks',
    name: 'QuickBooks',
    origins: hostOrigins(QUICKBOOKS_HOSTS),
    classify: classifyQuickBooks,
  },
  { id: 'sage', name: 'Sage', origins: hostOrigins(SAGE_HOSTS), classify: classifySage },
  { id: 'freeagent', name: 'FreeAgent', origins: FREEAGENT_ORIGINS, classify: classifyFreeAgent },
  {
    id: 'companies_house',
    name: 'Companies House',
    origins: hostOrigins(COMPANIES_HOUSE_HOSTS),
    classify: classifyCompaniesHouse,
  },
  {
    id: 'xpm',
    name: 'Xero Practice Manager',
    origins: hostOrigins(XPM_HOSTS),
    classify: classifyXpm,
  },
  { id: 'karbon', name: 'Karbon', origins: KARBON_ORIGINS, classify: classifyKarbon },
  { id: 'senta', name: 'IRIS Senta', origins: SENTA_ORIGINS, classify: classifySenta },
  {
    id: 'ignition',
    name: 'Ignition',
    origins: hostOrigins(IGNITION_HOSTS),
    classify: classifyIgnition,
  },
  ...HOST_TOOLS.map(
    (tool): Provider => ({
      id: tool.id,
      name: tool.name,
      origins: hostOrigins(tool.hosts),
      classify: (loc) => {
        const page = classifyHostTool(loc);
        return page?.id === tool.id ? { orgCode: null, workflow: page.workflow } : null;
      },
    }),
  ),
];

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
