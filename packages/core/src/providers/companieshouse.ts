import type { WorkflowId } from '../types.ts';
import type { PageLocation } from './xero.ts';

export interface CompaniesHousePage {
  /** The company number from the address, or null on pages about no one company. */
  orgCode: string | null;
  workflow: WorkflowId;
}

/**
 * Companies House's service for finding and filing for a company, and its older WebFiling
 * service. Sign-in pages and the service for following a company are left out.
 */
export const COMPANIES_HOUSE_HOSTS = [
  'find-and-update.company-information.service.gov.uk',
  'ewf.companieshouse.gov.uk',
] as const;

/**
 * Company numbers are eight characters: eight digits, or a two-letter prefix and six digits, such
 * as SC for Scotland, NI for Northern Ireland or OC for a limited liability partnership.
 */
const COMPANY = /\/company\/([0-9]{8}|[a-z]{2}[0-9]{6}|R[0-9]{7})(?=\/|$)/i;

/**
 * Classifies a Companies House page. The company comes from `/company/<number>` in the address,
 * which both the register and the filing services use. Every page counts as company filings.
 */
export function classifyCompaniesHouse(loc: PageLocation): CompaniesHousePage | null {
  const host = loc.host.toLowerCase();
  if (!(COMPANIES_HOUSE_HOSTS as readonly string[]).includes(host)) return null;
  const number = COMPANY.exec(loc.pathname)?.[1];
  return { orgCode: number ? number.toUpperCase() : null, workflow: 'filing' };
}
