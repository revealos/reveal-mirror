import { type SodiumError, type SodiumReader, sodiumReader } from '../net/sodium.ts';
import type { MappedSheet } from './columns.ts';
import { type Found, SODIUM_ORIGIN, type SourceId } from './found.ts';
import { type ReadOptions, readClients } from './read.ts';
import { type Progress, readSodium, type SodiumPractice, sodiumPractices } from './sodium.ts';

/** What a source can give. A page says no more about a connector than is true here. */
export interface Capabilities {
  /**
   * `live` asks the software itself, each time the owner presses. `file` reads what the owner
   * exported: it is as old as the export, and is brought up to date by exporting again.
   */
  how: 'live' | 'file';
  clients: boolean;
  /** Fees agreed with each client, rather than a price list or what was billed. */
  agreedFees: boolean;
  /** What was billed or paid. */
  revenue: boolean;
  companyNumbers: boolean;
  /** Several practices can be read with one authorisation. */
  practices: boolean;
}

interface Base {
  id: SourceId;
  name: string;
  /** Files in public/providers. */
  /** Its own mark, where its maker's terms do not ask for leave first. Otherwise a letter stands in. */
  logos: string[];
  can: Capabilities;
}

export interface LiveConnector extends Base {
  /** The address the owner allows Mirror to read before anything is asked. */
  origin: string;
  open(key: string, signal: AbortSignal): Reader;
}

export interface Reader {
  /** Checks the key and says which practices it can read. */
  practices(): Promise<SodiumPractice[]>;
  read(
    practice: SodiumPractice,
    options: { companies: boolean; onProgress: (p: Progress) => void },
  ): Promise<Found>;
  requests(): number;
}

export interface FileConnector extends Base {
  steps: string[];
  /** What to know before using it. */
  note: string;
  read(sheets: readonly MappedSheet[], options: ReadOptions): Found;
}

export type Fault = SodiumError['fault'];

const fromFile: Capabilities = {
  how: 'file',
  clients: true,
  agreedFees: true,
  revenue: true,
  companyNumbers: true,
  practices: false,
};

/**
 * Said wherever a client list is read straight from other software: each was built from its maker's
 * own instructions, and no practice's account has been read with it yet.
 */
export const NEW_HERE =
  'This is new, and was built from the maker’s own instructions rather than with a practice’s account. Check the names and fees it shows before you confirm them. Nothing is changed until you do.';

export const SODIUM: LiveConnector = {
  id: 'sodium',
  name: 'Sodium',
  logos: ['sodium.svg'],
  can: {
    how: 'live',
    clients: true,
    agreedFees: true,
    revenue: false,
    companyNumbers: true,
    practices: true,
  },
  origin: SODIUM_ORIGIN,
  open(key, signal) {
    const reader: SodiumReader = sodiumReader(key, { signal });
    return {
      practices: () => sodiumPractices(reader),
      read: (practice, options) => readSodium(reader, practice, options),
      requests: reader.requests,
    };
  },
};

/**
 * Senta is asked for one of the practice's own saved lists, whose columns are the practice's too.
 * What comes back is therefore confirmed column by column, as a file is.
 */
export const SENTA: FileConnector = {
  id: 'senta',
  name: 'Senta',
  logos: ['senta.png'],
  can: {
    how: 'live',
    clients: true,
    agreedFees: true,
    revenue: false,
    companyNumbers: true,
    practices: false,
  },
  steps: [
    'In Senta, open a client list with every client you want. Add columns for Accounting fees, Payment method and Company number, and copy the address of the page.',
    'As an administrator, open Settings, then Users, then Add integration. Name it Mirror and press Generate API Key.',
    'Paste the address and the key here.',
  ],
  note: 'Mirror makes one request, for that list, and never asks Senta to change anything. The key itself could do more, because Senta has none that only reads, so keep it private and deactivate the integration when you no longer need it. It goes only to your own Senta address.',
  read: readClients,
};

// The steps are from each maker's own help pages. None publishes the headings of its export, so
// Mirror works them out from the file and the person confirms them.
export const FILES: FileConnector[] = [
  {
    id: 'engager',
    name: 'Engager by TaxCalc',
    logos: [],
    can: fromFile,
    steps: [
      'In Engager, open Clients, then Data, then Export.',
      'Under Columns to export, add ID, client name, client status and company number.',
      'For each service you sell, add its fee and its fee period.',
      'Press Export, then choose the file here.',
    ],
    note: 'Save the columns as a preset in Engager and the next export takes one press.',
    read: readClients,
  },
  {
    id: 'brightmanager',
    name: 'BrightManager (AccountancyManager)',
    logos: [],
    can: { ...fromFile, agreedFees: false },
    steps: [
      'In BrightManager, open Clients, then Client List.',
      'Under Columns, switch on System Client ID, Client, Full Name, Client Type and Services.',
      'Load every client, press Export, then choose the file here.',
      'For fees, add a second file with a client and a fee on each line.',
    ],
    note: 'BrightManager’s help pages describe no export of agreed fees. Its profitability report shows what was invoiced, so Mirror keeps that apart and never uses it as a fee.',
    read: readClients,
  },
  {
    id: 'file',
    name: 'Another spreadsheet',
    logos: [],
    can: fromFile,
    steps: [
      'Use any CSV or Excel file with a column for the client.',
      'Add fees as one column, a column for each service, or a line for each service.',
      'Choose one file, or a client file and a service file together.',
    ],
    note: 'Mirror works out the columns and you confirm them before anything is brought in.',
    read: readClients,
  },
];

/** Software with a client export of its own, read as a spreadsheet. */
export interface Guide {
  id: string;
  name: string;
  logos: string[];
  steps: string;
  fees: string;
}

export const GUIDES: Guide[] = [
  {
    id: 'ignition',
    name: 'Ignition',
    logos: [],
    steps: 'Clients, Export, Active services. Ignition emails you the file.',
    fees: 'Has the agreed price of each service.',
  },
  {
    id: 'xero',
    name: 'Xero',
    logos: [],
    steps: 'In your practice’s own organisation: Contacts, Customers, the menu, Export.',
    fees: 'Has no fees. Xero cannot export repeating invoices.',
  },
  {
    id: 'karbon',
    name: 'Karbon',
    logos: ['karbon.svg'],
    steps: 'Contacts, then the Export icon at the top right. Only an administrator can.',
    fees: 'Has no fees that Karbon describes.',
  },
  {
    id: 'senta',
    name: 'Senta, from a file',
    logos: ['senta.png'],
    steps: 'Client list, select clients, Actions, Export.',
    fees: 'Has fees if your list shows a fee column.',
  },
  {
    id: 'pixie',
    name: 'Pixie',
    logos: [],
    steps: 'Client list, the three dots at the top right, Export clients to CSV file.',
    fees: 'Has no fees unless you keep them in a field of your own.',
  },
  {
    id: 'iris_elements',
    name: 'IRIS Elements',
    logos: [],
    steps: 'Clients, Client list, Actions, Export clients.',
    fees: 'Has no fees that IRIS describes.',
  },
  {
    id: 'taxdome',
    name: 'TaxDome',
    logos: [],
    steps: 'Clients, Accounts, the export icon. TaxDome emails you the file.',
    fees: 'Has no agreed fees that TaxDome describes.',
  },
  {
    id: 'fyi',
    name: 'FYI',
    logos: [],
    steps: 'Clients, View Tools, CSV Export.',
    fees: 'Has no fees that FYI describes.',
  },
  {
    id: 'xpm',
    name: 'Xero Practice Manager',
    logos: [],
    steps: 'Export your client list as a CSV.',
    fees: 'Has no fees that Xero describes.',
  },
  {
    id: 'capium',
    name: 'Capium',
    logos: ['capium.svg'],
    steps: 'Practice management, Reports, Clients by type report, Export As.',
    fees: 'Has no fees that Capium describes.',
  },
];
