/** The kinds of application Mirror can measure, in the order they are offered. */
export const APP_GROUPS = [
  'accounting',
  'documents',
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
  documents: 'Document capture',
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
