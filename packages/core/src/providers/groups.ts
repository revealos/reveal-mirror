/** The kinds of application Mirror can measure, in the order they are offered. */
export const APP_GROUPS = [
  'accounting',
  'capture',
  'practice',
  'tax',
  'review',
  'payroll',
  'reporting',
  'engagement',
  'payments',
  'ecommerce',
  'time',
  'compliance',
  'government',
  'communication',
  'files',
  'portals',
] as const;

export type AppGroup = (typeof APP_GROUPS)[number];

export const APP_GROUP_NAMES: Record<AppGroup, string> = {
  accounting: 'Accounting and bookkeeping',
  capture: 'Document capture',
  practice: 'Practice management',
  tax: 'Accounts production and tax',
  review: 'Review and month-end close',
  payroll: 'Payroll',
  reporting: 'Reporting and forecasting',
  engagement: 'Proposals and onboarding',
  payments: 'Payments and spend',
  ecommerce: 'E-commerce accounting',
  time: 'Time tracking',
  compliance: 'Compliance and AML',
  government: 'Government',
  communication: 'Email, chat and calls',
  files: 'Documents, spreadsheets and files',
  portals: 'Banks and supplier portals',
};

/**
 * Said beside a kind of application whose addresses serve personal use as well as work, so the
 * person sees it when choosing what to allow. Nothing on these pages is read either way.
 */
export const APP_GROUP_NOTES: Partial<Record<AppGroup, string>> = {
  communication:
    'Personal email and chats on these addresses are counted too. Allow only those you use for work.',
  files: 'Personal files on these addresses are counted too. Allow only those you use for work.',
  portals:
    'Some banks, such as Barclays, NatWest and American Express, use one address for personal and business accounts, so time on your own accounts is counted too. Allow only those you use for work.',
};
