/**
 * The tools a practice uses beside its ledgers, and its email, files, payment services and sales
 * platforms. Each one's time counts towards the area of work it is for, and its settings as
 * settings. A few have pages whose address names the client, or a task of its own; those are read
 * where the maker's published pages show the address. Everywhere else the client is not read: the
 * person is asked, and the client last worked on is suggested, as for any page that shows none.
 */
import type { WorkflowId } from '../types.ts';
import { hashRoute, isAccountPage, isFileStoreAccountPage } from './account.ts';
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
  /** A path where signing up is done for a client, so it is work. */
  signsUpClients?: string;
  /** The business the page is for, when the address names it. */
  client?: RegExp;
  /** Whether the maker's identifiers may repeat between practices, each with a subdomain of its own. */
  perPractice?: true;
  /** The same for applications that keep the page after `#`, without any leading `/`. */
  hashTasks?: readonly (readonly [RegExp, WorkflowId])[];
  /** Pages for another area of work than the rest, by path. The first that matches counts. */
  tasks?: readonly (readonly [RegExp, WorkflowId])[];
}

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

export const HOST_TOOLS = [
  {
    id: 'zoho_books',
    name: 'Zoho Books',
    group: 'accounting',
    hosts: ['books.zoho.com', 'books.zoho.eu', 'books.zoho.uk'],
    workflow: 'other',
    hashTasks: [[/^invoices(?=[/?]|$)/i, 'sales']],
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
    hashTasks: [
      [/^(?:invoices|quotes)(?=[/?]|$)/i, 'sales'],
      [/^purchase(?:s|orders)(?=[/?]|$)/i, 'purchases'],
      [/^bankaccounts\/[^/]+\/reconciliations(?=[/?]|$)/i, 'bank_reconciliation'],
      [/^bankaccounts(?=[/?]|$)/i, 'transactions'],
      [/^vat\/return(?=[/?]|$)/i, 'tax'],
      [/^reports(?=[/?]|$)/i, 'reporting'],
    ],
  },
  {
    id: 'dext',
    name: 'Dext',
    group: 'capture',
    hosts: ['app.dext.com'],
    workflow: 'purchases',
    tasks: [
      [/\/customers(?:\/\d+)?$/i, 'sales'],
      [/\/bank\/.*transactions$/i, 'transactions'],
      [/^\/clients$/i, 'practice'],
    ],
  },
  {
    id: 'hubdoc',
    name: 'Hubdoc',
    group: 'capture',
    hosts: ['app.hubdoc.com'],
    workflow: 'purchases',
  },
  {
    id: 'apron',
    name: 'Apron',
    group: 'capture',
    hosts: ['app.getapron.com'],
    workflow: 'purchases',
    // `hub` is the practice's own area.
    client: /^\/companies\/(?!hub(?:\/|$))([a-z0-9-]{4,64})(?=\/|$)/i,
    tasks: [
      [/^\/companies\/hub(?=\/|$)/i, 'practice'],
      [/^\/companies\/[^/]+\/(?:get-paid|bookkeeping\/sales-documents)(?=\/|$)/i, 'sales'],
      [/^\/companies\/[^/]+\/(?:bank-feed|bank-statements)(?=\/|$)/i, 'bank_reconciliation'],
      [/^\/companies\/[^/]+\/pay\/invoices\/payroll(?=\/|$)/i, 'payroll'],
      [/^\/companies\/[^/]+\/contacts(?=\/|$)/i, 'contacts'],
    ],
  },
  {
    id: 'autoentry',
    name: 'AutoEntry',
    group: 'capture',
    hosts: ['data.autoentry.com'],
    workflow: 'purchases',
    client:
      /^\/(?:companies|invoices|expenses|supplierstatement(?:\/(?:view|reconcile))?|statements|lists)\/(\d{1,12})(?=\/|$)/i,
    tasks: [
      [/^\/(?:companies|invoices)\/\d+\/sales(?=\/|$)/i, 'sales'],
      [/^\/statements(?=\/|$)/i, 'transactions'],
    ],
  },
  {
    id: 'briefcase',
    name: 'Briefcase',
    group: 'capture',
    hosts: ['app.briefcase.so'],
    workflow: 'other',
    client: /^\/business\/([\w-]{4,64})(?=\/|$)/i,
    tasks: [
      [/^\/business\/[^/]+\/(?:briefcase-ledger\/)?sales(?=\/|$)/i, 'sales'],
      [
        /^\/business\/[^/]+\/(?:costs|briefcase-ledger\/costs|supplier-statements|expense-claims|payments|payment-runs|mileage-claims|mileage-batches)(?=\/|$)/i,
        'purchases',
      ],
      [
        /^\/business\/[^/]+\/(?:bank-accounts|bank-statements|accounts\/[^/]+\/transactions)(?=\/|$)/i,
        'bank_reconciliation',
      ],
      [
        /^\/business\/[^/]+\/(?:accounts\/(?:journals|repeating-journals)|prepayments|accrued-expenses|deferred-income|fixed-assets)(?=\/|$)/i,
        'transactions',
      ],
      [
        /^\/business\/[^/]+\/accounts\/(?:reports|balance-sheet|profit-and-loss|trial-balance|aged-creditors|aged-debtors)(?=\/|$)/i,
        'reporting',
      ],
      [
        /^\/business\/[^/]+\/(?:vat-returns|cis|mtd-itsa|self-assessment|accounts\/cis-(?:monthly-return|suffered))(?=\/|$)/i,
        'tax',
      ],
      [/^\/business\/[^/]+\/payroll(?=\/|$)/i, 'payroll'],
      [/^\/business\/[^/]+\/(?:year-end|working-papers)(?=\/|$)/i, 'filing'],
      [/^\/business\/[^/]+\/contacts(?=\/|$)/i, 'contacts'],
    ],
  },
  {
    id: 'lightyear',
    name: 'Lightyear',
    group: 'capture',
    hosts: ['app.lightyear.cloud'],
    workflow: 'purchases',
  },
  {
    id: 'wellybox',
    name: 'WellyBox',
    group: 'capture',
    hosts: ['app.wellybox.com'],
    workflow: 'purchases',
  },
  {
    id: 'getmyinvoices',
    name: 'GetMyInvoices',
    group: 'capture',
    hosts: ['login.getmyinvoices.com'],
    workflow: 'purchases',
  },
  {
    id: 'datamolino',
    name: 'Datamolino',
    group: 'capture',
    hosts: ['app.datamolino.com'],
    workflow: 'purchases',
  },
  {
    id: 'receipt_bot',
    name: 'Receipt Bot',
    group: 'capture',
    hosts: ['app.receipt-bot.com'],
    workflow: 'purchases',
  },
  {
    id: 'otto',
    name: 'Otto Capture',
    group: 'capture',
    hosts: ['capture.withotto.app', 'portal.withotto.app'],
    workflow: 'purchases',
    aliases: ['Otto'],
  },
  {
    id: 'reveal',
    name: 'Reveal',
    group: 'capture',
    hosts: ['app.revealos.com'],
    workflow: 'purchases',
    client: /^\/v3\/clients\/([a-z0-9-]{4,64})(?=\/|$)/i,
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
    notApp: ['get', 'help', 'support', 'login', 'portal', 'shared', 'hosting'],
    // The client's hub, and its tabs. Lists such as `/invoices` do not name the client.
    client: /^\/clients\/hub\/([a-z0-9-]{1,40})(?=\/|$)/i,
    perPractice: true,
    tasks: [
      [/^\/(?:emails|meetings)(?=\/|$)/i, 'communication'],
      [/^\/clients\/hub\/[^/]+\/(?:messages|meetings)(?=\/|$)/i, 'communication'],
      [/^\/(?:aml|clients\/hub\/[^/]+\/(?:aml|xama_aml))(?=\/|$)/i, 'compliance'],
      [/^\/clients\/hub\/[^/]+\/files(?=\/|$)/i, 'documents'],
      [/^\/preferences(?=\/|$)/i, 'settings'],
    ],
  },
  {
    id: 'pixie',
    name: 'Pixie',
    group: 'practice',
    hosts: ['usepixie.net', 'app.usepixie.net'],
    workflow: 'practice',
    client: new RegExp(`^/clients/(\\d{1,12}|${UUID})(?=/|$)`, 'i'),
    tasks: [[/^\/inbox(?=\/|$)/i, 'communication']],
  },
  {
    id: 'sodium',
    name: 'Sodium',
    group: 'practice',
    hosts: ['app.sodiumhq.com'],
    workflow: 'practice',
    client:
      /^\/clients\/(?!(?:bulk-[a-z]+|enrichment|export|import|saved|new|internal-reference-availability|third-party-mappings|tidy-contact-details)(?:\/|$))([\w-]{1,64})(?=\/|$)/i,
    tasks: [
      [/^\/(?:email|messages)(?=\/|$)/i, 'communication'],
      [/^\/payroll(?=\/|$)/i, 'payroll'],
      [/^\/clients\/[^/]+\/mtd(?=\/|$)/i, 'tax'],
      [/^\/clients\/[^/]+\/documents(?=\/|$)/i, 'documents'],
    ],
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
    // `/search/<group>/<client>/<job>`. Nought stands for none.
    client: /^\/search\/\d{1,12}\/([1-9]\d{0,11})(?=\/|$)/i,
    tasks: [
      [/^\/(?:documents|search\/\d+\/\d+\/\d+\/documents)(?=\/|$)/i, 'documents'],
      [
        /^\/(?:practice|job|task|document|forms|secure_link|time_invoices|invoices)_settings(?=\/|$)/i,
        'settings',
      ],
    ],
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
    client: new RegExp(
      `^/(?:client-management/(?:client|prospect|trust)|accounts-production/periods|capital-assets/client|(?:corporation-tax|external|mtd)/(?:[^/]+/){0,6}?client)/(${UUID})(?=/|$)`,
      'i',
    ),
    tasks: [
      [/^\/client-management\/[a-z-]+\/[^/]+\/(?:vat|mtd|tax-planning|taxfiler)(?=\/|$)/i, 'tax'],
      [/^\/client-management\/(?:id-checks|[a-z-]+\/[^/]+\/(?:aml|audit))(?=\/|$)/i, 'compliance'],
      [
        /^\/(?:corporation-tax|mtd|vat|self-assessment|capital-allowances|tax-accounts-due-dates)(?=\/|$)/i,
        'tax',
      ],
      [/^\/(?:accounts-production|company-secretarial|company-formations)(?=\/|$)/i, 'filing'],
      [/^\/(?:aml|kyc|risk-assessment|suspicious-activity)(?=\/|$)/i, 'compliance'],
      [
        /^\/(?:client-management|proposal-management|time-and-expenses|timesheets-dashboard)(?=\/|$)/i,
        'practice',
      ],
    ],
  },
  {
    id: 'brighttax',
    name: 'BrightTax',
    group: 'tax',
    hosts: ['tax.brightsg.com'],
    workflow: 'tax',
    aliases: ['BTCSoftware', 'BTC Hub'],
    client:
      /^\/(?:client\/(?:individual|organisation)|task\/new|[ip]tr\/\d{4}|vat|itsa|ap\/yea\/view|ct\/ctr\/view)\/(?!(?:external|hmrc|hmrc_token)(?:\/|$))([\w-]{1,64})(?=\/|$)/i,
    tasks: [
      [/^\/ap(?=\/|$)/i, 'filing'],
      [/^\/(?:client|task)(?=\/|$)/i, 'practice'],
    ],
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
    tasks: [[/^\/(?:[^/]+\/)?app\/clients\/receipt-capture(?=\/|$)/i, 'purchases']],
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
    // A group holds several businesses, so only a business within one is read.
    client: /^\/groups\/[^/]+\/entities\/([a-z0-9-]{4,64})(?=\/|$)/i,
    tasks: [
      [/^\/groups\/[^/]+\/entities\/[^/]+\/recs(?=\/|$)/i, 'bank_reconciliation'],
      [/^\/groups\/[^/]+\/(?:entities\/[^/]+\/)?flux(?=\/|$)/i, 'reporting'],
      [/^\/groups\/[^/]+\/workflow(?=\/|$)/i, 'practice'],
    ],
  },
  {
    id: 'silverfin',
    name: 'Silverfin',
    group: 'review',
    hosts: ['live.getsilverfin.com'],
    workflow: 'filing',
    // `/f/<firm>/<company>`.
    client: /^\/f\/\d{1,12}\/(\d{1,12})(?=\/ledgers(?:\/|$))/i,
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
    tasks: [
      [/^\/checklist(?=\/|$)/i, 'practice'],
      [/^\/(?:flux-analysis|reporting)(?=\/|$)/i, 'reporting'],
      [/^\/(?:amortization|depreciation)(?=\/|$)/i, 'transactions'],
    ],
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
    client:
      /^\/(?!(?:go|organisations|employers|accept-invitation)\/)([\w-]{1,64})\/(?:analysis|employees|onboarding|payroll|pensions|profile|revenue|rti)(?=\/|$)/i,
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
    client:
      /^\/(?:companies(?:\/csv)?|adjustments|non-financial-data)\/(?!(?:new|oauth|csv)(?:\/|$))([a-z0-9-]{4,64})\/?$/i,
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
    client: /^\/client\/(?!(?:search|by-registration)(?:\/|$))([a-z0-9-]{1,40})(?=\/|$)/i,
    tasks: [[/^\/client\/[^/]+\/aml(?=\/|$)/i, 'compliance']],
  },
  {
    id: 'content_snare',
    name: 'Content Snare',
    group: 'engagement',
    hosts: ['app.contentsnare.com'],
    workflow: 'practice',
    client:
      /^\/clients\/(?!(?:aml|new|companies|import|active|archived|portal)(?:\/|$))([a-z0-9-]{1,40})(?=\/|$)/i,
    tasks: [[/^\/clients\/aml(?=\/|$)/i, 'compliance']],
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
    tasks: [[/^\/(?:vat-report|vat-transactions-summary|ec-sales-list)(?=\/|$)/i, 'tax']],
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
  {
    id: 'adfin',
    name: 'Adfin',
    group: 'payments',
    hosts: ['console.adfin.com'],
    workflow: 'sales',
  },
  {
    id: 'gocardless',
    name: 'GoCardless',
    group: 'payments',
    hosts: ['manage.gocardless.com'],
    workflow: 'sales',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    group: 'payments',
    hosts: ['dashboard.stripe.com'],
    workflow: 'sales',
  },
  {
    id: 'telleroo',
    name: 'Telleroo',
    group: 'payments',
    hosts: ['app.telleroo.com'],
    workflow: 'purchases',
  },
  {
    id: 'modulr',
    name: 'Modulr',
    group: 'payments',
    hosts: ['secure.modulrfinance.com', 'app.modulrfinance.com'],
    workflow: 'purchases',
  },
  {
    id: 'approvalmax',
    name: 'ApprovalMax',
    group: 'payments',
    hosts: ['app.approvalmax.com'],
    workflow: 'purchases',
  },
  {
    id: 'pleo',
    name: 'Pleo',
    group: 'payments',
    hosts: ['app.pleo.io'],
    workflow: 'purchases',
  },
  {
    id: 'soldo',
    name: 'Soldo',
    group: 'payments',
    hosts: ['manage.soldo.com'],
    workflow: 'purchases',
  },
  {
    id: 'spendesk',
    name: 'Spendesk',
    group: 'payments',
    hosts: ['app.spendesk.com'],
    workflow: 'purchases',
  },
  {
    id: 'smartsearch',
    name: 'SmartSearch',
    group: 'compliance',
    hosts: ['app.smartsearch.com'],
    workflow: 'compliance',
  },
  {
    id: 'amlcc',
    name: 'AMLCC',
    group: 'compliance',
    hosts: ['1.amlcc.com'],
    workflow: 'compliance',
  },
  {
    id: 'xama',
    name: 'Xama',
    group: 'compliance',
    hosts: ['platform.xamatech.com'],
    workflow: 'compliance',
    client: /^\/portal\/(?:hub|crm)\/clients\/([a-z0-9-]{1,40})(?=\/|$)/i,
  },
  {
    id: 'credas',
    name: 'Credas',
    group: 'compliance',
    hosts: ['portal.credas.com'],
    workflow: 'compliance',
  },
  {
    id: 'thirdfort',
    name: 'Thirdfort',
    group: 'compliance',
    hosts: ['portal.thirdfort.com'],
    workflow: 'compliance',
  },
  {
    id: 'veriphy',
    name: 'Veriphy',
    group: 'compliance',
    hosts: ['secure.veriphy.co.uk'],
    workflow: 'compliance',
  },
  {
    id: 'gmail',
    name: 'Gmail',
    group: 'communication',
    hosts: ['mail.google.com'],
    workflow: 'communication',
    paths: ['/mail'],
  },
  {
    id: 'outlook',
    name: 'Outlook',
    group: 'communication',
    hosts: [
      'outlook.office.com',
      'outlook.office365.com',
      'outlook.cloud.microsoft',
      'outlook.live.com',
    ],
    workflow: 'communication',
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    group: 'communication',
    hosts: ['teams.microsoft.com', 'teams.cloud.microsoft', 'teams.live.com'],
    workflow: 'communication',
    aliases: ['Teams'],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Web',
    group: 'communication',
    hosts: ['web.whatsapp.com'],
    workflow: 'communication',
    aliases: ['WhatsApp'],
  },
  {
    id: 'slack',
    name: 'Slack',
    group: 'communication',
    hosts: ['app.slack.com'],
    workflow: 'communication',
  },
  {
    id: 'zoom',
    name: 'Zoom',
    group: 'communication',
    hosts: ['app.zoom.us'],
    workflow: 'communication',
    paths: ['/wc'],
  },
  {
    id: 'google_meet',
    name: 'Google Meet',
    group: 'communication',
    hosts: ['meet.google.com'],
    workflow: 'communication',
    aliases: ['Meet'],
  },
  {
    id: 'ringcentral',
    name: 'RingCentral',
    group: 'communication',
    hosts: ['app.ringcentral.com'],
    workflow: 'communication',
  },
  {
    id: 'circleloop',
    name: 'CircleLoop',
    group: 'communication',
    hosts: ['app.circleloop.com'],
    workflow: 'communication',
  },
  {
    id: 'microsoft_365',
    name: 'Microsoft 365',
    group: 'files',
    hosts: [
      '*.sharepoint.com',
      'excel.cloud.microsoft',
      'word.cloud.microsoft',
      'm365.cloud.microsoft',
      'onedrive.cloud.microsoft',
      'onedrive.live.com',
    ],
    workflow: 'documents',
    aliases: ['Excel', 'Word', 'SharePoint', 'OneDrive', 'Office'],
  },
  {
    id: 'google_workspace',
    name: 'Google Docs, Sheets and Drive',
    group: 'files',
    hosts: ['docs.google.com', 'drive.google.com'],
    workflow: 'documents',
    aliases: ['Google Sheets', 'Google Docs', 'Google Drive'],
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    group: 'files',
    hosts: ['www.dropbox.com'],
    workflow: 'documents',
    paths: ['/home', '/preview', '/scl'],
  },
  {
    id: 'adobe_acrobat',
    name: 'Adobe Acrobat',
    group: 'files',
    hosts: ['acrobat.adobe.com', 'documentcloud.adobe.com'],
    workflow: 'documents',
    aliases: ['Acrobat', 'PDF'],
  },
  {
    id: 'notion',
    name: 'Notion',
    group: 'files',
    hosts: ['app.notion.com'],
    workflow: 'documents',
  },
  {
    id: 'shopify',
    name: 'Shopify',
    group: 'portals',
    hosts: ['admin.shopify.com'],
    workflow: 'sales',
  },
  {
    id: 'ebay',
    name: 'eBay Seller Hub',
    group: 'portals',
    hosts: ['www.ebay.co.uk'],
    workflow: 'sales',
    aliases: ['eBay'],
    paths: ['/sh'],
  },
  {
    id: 'square',
    name: 'Square',
    group: 'portals',
    hosts: ['app.squareup.com'],
    workflow: 'sales',
    paths: ['/dashboard'],
  },
  {
    id: 'sumup',
    name: 'SumUp',
    group: 'portals',
    hosts: ['me.sumup.com'],
    workflow: 'sales',
  },
  {
    id: 'hmrc',
    name: 'HMRC online services',
    group: 'government',
    hosts: ['www.tax.service.gov.uk'],
    workflow: 'tax',
    aliases: ['HMRC', 'Agent services', 'Government Gateway', 'Self Assessment', 'VAT'],
    // The agent, business and Self Assessment services, not the personal tax account, the
    // public guidance or the sign-in on the same host. A UTR or VAT number in the address is
    // dropped with the rest of it.
    paths: [
      '/agent-services-account',
      '/agent-client-relationships',
      '/agent-subscription',
      '/business-account',
      '/vat-through-software',
      '/self-assessment',
      '/self-assessment-file',
      '/manage-self-assessment/agents',
      '/report-quarterly/income-and-expenses/view/agents',
      '/update-and-submit-income-tax-return',
    ],
    signsUpClients: '/vat-through-software/sign-up',
  },
] as const satisfies readonly HostTool[];

export type HostToolId = (typeof HOST_TOOLS)[number]['id'];

const WHOLE_UUID = new RegExp(`^${UUID}$`, 'i');
const SETTINGS = /\/settings\b/i;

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
  if (!tool) return null;
  // File stores name folders and files in the address, so a word there may say nothing about
  // the page.
  const named = tool.group === 'files';
  const forClient = tool.signsUpClients && loc.pathname.startsWith(`${tool.signsUpClients}/`);
  if (!forClient && (named ? isFileStoreAccountPage(loc) : isAccountPage(loc))) return null;
  const found = tool.client?.exec(loc.pathname)?.[1];
  // The same identifier in capitals is the same client.
  const code = found && WHOLE_UUID.test(found) ? found.toLowerCase() : found;
  const orgCode = code && tool.perPractice ? `${host.split('.')[0]}:${code}` : (code ?? null);
  const settings = !named && (SETTINGS.test(loc.pathname) || SETTINGS.test(hashRoute(loc) ?? ''));
  return {
    id: tool.id as HostToolId,
    orgCode,
    workflow: settings
      ? 'settings'
      : (tool.tasks?.find(([path]) => path.test(loc.pathname))?.[1] ??
        tool.hashTasks?.find(([part]) => part.test((loc.hash ?? '').replace(/^#?\/?/, '')))?.[1] ??
        tool.workflow),
  };
}
