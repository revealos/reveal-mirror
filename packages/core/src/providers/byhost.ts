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
  /**
   * For a host written `*.example.com`, one subdomain per practice: the subdomains that are the
   * maker's own website, help or sign-in rather than the application. `www` never counts.
   */
  notApp?: readonly string[];
  /** A pattern the whole host must also match, where the maker's subdomains follow one. */
  hostRule?: RegExp;
  /** Only addresses under these paths are the application; the host also serves other things. */
  paths?: readonly string[];
  /** The business the page is for, when the address names it by a number. */
  client?: RegExp;
}

export const HOST_TOOLS = [
  {
    id: 'zoho_books',
    name: 'Zoho Books',
    group: 'accounting',
    hosts: ['books.zoho.com', 'books.zoho.eu', 'books.zoho.uk'],
    workflow: 'other',
  },
  {
    id: 'freshbooks',
    name: 'FreshBooks',
    group: 'accounting',
    hosts: ['my.freshbooks.com'],
    workflow: 'other',
  },
  {
    id: 'kashflow',
    name: 'KashFlow',
    group: 'accounting',
    hosts: ['app.kashflow.com', 'kfc-app.kashflow.com'],
    workflow: 'other',
  },
  {
    id: 'dext',
    name: 'Dext',
    group: 'documents',
    hosts: ['app.dext.com'],
    workflow: 'purchases',
  },
  {
    id: 'hubdoc',
    name: 'Hubdoc',
    group: 'documents',
    hosts: ['app.hubdoc.com'],
    workflow: 'purchases',
  },
  {
    id: 'apron',
    name: 'Apron',
    group: 'documents',
    hosts: ['app.getapron.com'],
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
    id: 'lightyear',
    name: 'Lightyear',
    group: 'documents',
    hosts: ['app.lightyear.cloud'],
    workflow: 'purchases',
  },
  {
    id: 'wellybox',
    name: 'WellyBox',
    group: 'documents',
    hosts: ['app.wellybox.com'],
    workflow: 'purchases',
  },
  {
    id: 'getmyinvoices',
    name: 'GetMyInvoices',
    group: 'documents',
    hosts: ['login.getmyinvoices.com'],
    workflow: 'purchases',
  },
  {
    id: 'datamolino',
    name: 'Datamolino',
    group: 'documents',
    hosts: ['app.datamolino.com'],
    workflow: 'purchases',
  },
  {
    id: 'receipt_bot',
    name: 'Receipt Bot',
    group: 'documents',
    hosts: ['app.receipt-bot.com'],
    workflow: 'purchases',
  },
  {
    id: 'otto',
    name: 'Otto Capture',
    group: 'documents',
    hosts: ['capture.withotto.app', 'portal.withotto.app'],
    workflow: 'purchases',
    aliases: ['Otto'],
  },
  {
    id: 'reveal',
    name: 'Reveal',
    group: 'documents',
    hosts: ['app.revealos.com'],
    workflow: 'purchases',
  },
  {
    id: 'brightmanager',
    name: 'BrightManager',
    group: 'practice',
    hosts: ['manager.brightsg.com'],
    workflow: 'practice',
    aliases: ['AccountancyManager'],
  },
  {
    id: 'engager',
    name: 'Engager',
    group: 'practice',
    hosts: ['*.engager.app'],
    workflow: 'practice',
    aliases: ['Client Engager', 'TaxCalc Engager'],
    notApp: ['get', 'help', 'support', 'login'],
  },
  {
    id: 'pixie',
    name: 'Pixie',
    group: 'practice',
    hosts: ['usepixie.net', 'app.usepixie.net'],
    workflow: 'practice',
  },
  {
    id: 'sodium',
    name: 'Sodium',
    group: 'practice',
    hosts: ['app.sodiumhq.com'],
    workflow: 'practice',
  },
  {
    id: 'taxdome',
    name: 'TaxDome',
    group: 'practice',
    hosts: ['*.taxdome.com'],
    workflow: 'practice',
    notApp: ['help', 'blog', 'status', 'api', 'academy', 'docs'],
  },
  {
    id: 'glide',
    name: 'Glide',
    group: 'practice',
    hosts: ['gapp.glideworkpm.com'],
    workflow: 'practice',
  },
  {
    id: 'fyi',
    name: 'FYI',
    group: 'practice',
    hosts: ['go.fyi.app'],
    workflow: 'practice',
    aliases: ['FYI Docs'],
  },
  {
    id: 'cch_ifirm',
    name: 'CCH iFirm',
    group: 'practice',
    hosts: ['ukie.cchifirm.com', 'uk.cchifirm.com'],
    workflow: 'practice',
    aliases: ['CCH'],
  },
  {
    id: 'cch_oneclick',
    name: 'CCH OneClick',
    group: 'practice',
    hosts: ['*.accountantspace.co.uk'],
    workflow: 'practice',
    aliases: ['CCH'],
  },
  {
    id: 'iris_openspace',
    name: 'IRIS OpenSpace',
    group: 'practice',
    hosts: ['www.irisopenspace.co.uk'],
    workflow: 'practice',
    aliases: ['IRIS'],
  },
  {
    id: 'sage_accountants',
    name: 'Sage for Accountants',
    group: 'practice',
    hosts: ['app.sageone.com'],
    workflow: 'practice',
    aliases: ['Sage Accountant Cloud'],
    paths: ['/accountants'],
  },
  {
    id: 'vinyl',
    name: 'Vinyl',
    group: 'practice',
    hosts: ['app.usevinyl.com'],
    workflow: 'practice',
  },
  {
    id: 'iris_elements',
    name: 'IRIS Elements',
    group: 'tax',
    hosts: ['elements.iris.co.uk', 'www.irishub.co.uk'],
    workflow: 'other',
    aliases: ['Taxfiler', 'IRIS'],
  },
  {
    id: 'brighttax',
    name: 'BrightTax',
    group: 'tax',
    hosts: ['tax.brightsg.com'],
    workflow: 'tax',
    aliases: ['BTCSoftware', 'BTC Hub'],
  },
  {
    id: 'capium',
    name: 'Capium',
    group: 'tax',
    hosts: ['app.capium.com', 'appv4.capium.com', 'account.capium.com'],
    workflow: 'filing',
  },
  {
    id: 'nomi',
    name: 'Nomi',
    group: 'tax',
    hosts: ['live.nomi.co.uk'],
    workflow: 'filing',
  },
  {
    id: 'gosimpletax',
    name: 'GoSimpleTax',
    group: 'tax',
    hosts: ['accounts.gosimpletax.com'],
    workflow: 'tax',
  },
  {
    id: 'xenon',
    name: 'Xenon Connect',
    group: 'review',
    hosts: ['app.xenonconnect.com'],
    workflow: 'transactions',
  },
  {
    id: 'xbert',
    name: 'XBert',
    group: 'review',
    hosts: ['app.xbert.io'],
    workflow: 'transactions',
  },
  {
    id: 'dext_precision',
    name: 'Dext Precision',
    group: 'review',
    hosts: ['precision.dext.com', 'app.xavier-analytics.com'],
    workflow: 'transactions',
    aliases: ['Xavier'],
  },
  {
    id: 'mayday',
    name: 'Mayday',
    group: 'review',
    hosts: ['my.getmayday.com'],
    workflow: 'transactions',
  },
  {
    id: 'silverfin',
    name: 'Silverfin',
    group: 'review',
    hosts: ['live.getsilverfin.com'],
    workflow: 'filing',
  },
  {
    id: 'caseware',
    name: 'Caseware Cloud',
    group: 'review',
    hosts: ['uk.casewarecloud.com', 'eu.casewarecloud.com'],
    workflow: 'filing',
    aliases: ['Caseware'],
  },
  {
    id: 'blackline',
    name: 'BlackLine',
    group: 'review',
    hosts: ['*.blackline.com'],
    workflow: 'bank_reconciliation',
    hostRule: /^[a-z0-9-]+\.[a-z]{2,3}\d{0,2}\.blackline\.com$/,
  },
  {
    id: 'floqast',
    name: 'FloQast',
    group: 'review',
    hosts: ['www.floqast.app', 'eu.floqast.app'],
    workflow: 'bank_reconciliation',
  },
  {
    id: 'staffology',
    name: 'Staffology',
    group: 'payroll',
    hosts: ['app.staffology.co.uk'],
    workflow: 'payroll',
    aliases: ['IRIS Payroll'],
  },
  {
    id: 'brightpay',
    name: 'BrightPay',
    group: 'payroll',
    hosts: ['brightpay.cloud', '*.brightpay.com'],
    workflow: 'payroll',
    aliases: ['BrightPay Connect', 'BrightPay Cloud'],
    hostRule: /^(?:brightpay\.cloud|uk-\d\d-\d\d\.brightpay\.com)$/,
  },
  {
    id: 'employment_hero',
    name: 'Employment Hero',
    group: 'payroll',
    hosts: ['*.yourpayroll.co.uk', 'secure.employmenthero.com'],
    workflow: 'payroll',
    aliases: ['KeyPay'],
    notApp: ['api'],
    client: /^\/business\/(\d{1,12})(?=\/|$)/i,
  },
  {
    id: 'freshpay',
    name: 'FreshPay',
    group: 'payroll',
    hosts: ['app.freshpay.cloud'],
    workflow: 'payroll',
  },
  {
    id: 'payfit',
    name: 'PayFit',
    group: 'payroll',
    hosts: ['app.payfit.com'],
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
  {
    id: 'float',
    name: 'Float',
    group: 'reporting',
    hosts: ['my.floatapp.com'],
    workflow: 'reporting',
  },
  {
    id: 'futrli',
    name: 'Futrli',
    group: 'reporting',
    hosts: ['do.futrli.com', 'app.futrli.com'],
    workflow: 'reporting',
  },
  {
    id: 'joiin',
    name: 'Joiin',
    group: 'reporting',
    hosts: ['app.joiin.co'],
    workflow: 'reporting',
  },
  {
    id: 'calxa',
    name: 'Calxa',
    group: 'reporting',
    hosts: ['cloud.calxa.com'],
    workflow: 'reporting',
  },
  {
    id: 'goproposal',
    name: 'GoProposal',
    group: 'engagement',
    hosts: ['app.goproposal.com'],
    workflow: 'practice',
  },
  {
    id: 'socket',
    name: 'Socket',
    group: 'engagement',
    hosts: ['app.usesocket.com'],
    workflow: 'practice',
  },
  {
    id: 'content_snare',
    name: 'Content Snare',
    group: 'engagement',
    hosts: ['app.contentsnare.com'],
    workflow: 'practice',
  },
  {
    id: 'docusign',
    name: 'DocuSign',
    group: 'engagement',
    hosts: ['app.docusign.com', 'apps.docusign.com'],
    workflow: 'practice',
  },
  {
    id: 'adobe_sign',
    name: 'Adobe Acrobat Sign',
    group: 'engagement',
    hosts: ['secure.adobesign.com', '*.adobesign.com'],
    workflow: 'practice',
    aliases: ['Adobe Sign', 'EchoSign'],
    hostRule: /^(?:secure\.adobesign\.com|[a-z0-9-]+\.[a-z]{2}\d\.adobesign\.com)$/,
  },
  {
    id: 'a2x',
    name: 'A2X',
    group: 'ecommerce',
    hosts: ['app.a2xaccounting.com'],
    workflow: 'sales',
  },
  {
    id: 'link_my_books',
    name: 'Link My Books',
    group: 'ecommerce',
    hosts: ['app.linkmybooks.com'],
    workflow: 'sales',
  },
  {
    id: 'synder',
    name: 'Synder',
    group: 'ecommerce',
    hosts: ['go.synder.com'],
    workflow: 'sales',
  },
  {
    id: 'tradebox',
    name: 'Tradebox',
    group: 'ecommerce',
    hosts: ['app.tradebox.co.uk'],
    workflow: 'sales',
  },
  {
    id: 'webgility',
    name: 'Webgility',
    group: 'ecommerce',
    hosts: ['my.webgility.com', 'portal.webgility.com'],
    workflow: 'sales',
  },
  {
    id: 'clockify',
    name: 'Clockify',
    group: 'time',
    hosts: ['app.clockify.me'],
    workflow: 'practice',
  },
  {
    id: 'toggl',
    name: 'Toggl Track',
    group: 'time',
    hosts: ['track.toggl.com'],
    workflow: 'practice',
    aliases: ['Toggl'],
  },
  {
    id: 'harvest',
    name: 'Harvest',
    group: 'time',
    hosts: ['*.harvestapp.com'],
    workflow: 'practice',
    notApp: ['id', 'api', 'help', 'status'],
  },
  {
    id: 'timecamp',
    name: 'TimeCamp',
    group: 'time',
    hosts: ['app.timecamp.com'],
    workflow: 'practice',
  },
  {
    id: 'timely',
    name: 'Timely',
    group: 'time',
    hosts: ['app.timelyapp.com'],
    workflow: 'practice',
    aliases: ['Memory'],
  },
  {
    id: 'memtime',
    name: 'Memtime',
    group: 'time',
    hosts: ['portal.memtime.com'],
    workflow: 'practice',
  },
] as const satisfies readonly HostTool[];

export type HostToolId = (typeof HOST_TOOLS)[number]['id'];

/** Signing in, signing up or out: not work on anything. */
const ACCOUNT =
  /\/(?:sign[-_/]?(?:in|up|out)|log[-_]?(?:in|out)\d?|signups?)(?:\.[a-z]{2,4})?(?:\/|$)/i;

function servesTool(tool: HostTool, host: string, pathname: string): boolean {
  if (tool.hostRule && !tool.hostRule.test(host)) return false;
  if (tool.paths && !tool.paths.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return false;
  }
  return tool.hosts.some((h) => {
    if (!h.startsWith('*.')) return h === host;
    const suffix = h.slice(1);
    if (!host.endsWith(suffix) || host.length === suffix.length) return false;
    const label = host.slice(0, -suffix.length).split('.')[0] ?? '';
    return label !== 'www' && !(tool.notApp ?? []).includes(label);
  });
}

/** The application, business if the address names one, and area of work for a page, or null. */
export function classifyHostTool(
  loc: PageLocation,
): { id: HostToolId; orgCode: string | null; workflow: WorkflowId } | null {
  const host = loc.host.toLowerCase();
  const tool = (HOST_TOOLS as readonly HostTool[]).find((t) => servesTool(t, host, loc.pathname));
  if (!tool || ACCOUNT.test(loc.pathname)) return null;
  const orgCode = tool.client?.exec(loc.pathname)?.[1] ?? null;
  const settings = /\/settings\b/i.test(loc.pathname);
  return {
    id: tool.id as HostToolId,
    orgCode,
    workflow: settings ? 'settings' : tool.workflow,
  };
}
