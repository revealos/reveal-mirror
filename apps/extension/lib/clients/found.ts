import type { MatchBasis, Term } from '@mirror/core';

/** What the owner is asked to allow before anything is read from Sodium. */
export const SODIUM_ORIGIN = 'https://api.sodiumhq.com/*';

/** Where a client list can come from. Each has its own connector. */
export type SourceId = 'sodium' | 'senta' | 'engager' | 'brightmanager' | 'file';

/** Sources Mirror asks itself, with a key, rather than from a file. */
export const isLive = (s: { source: SourceId }) => s.source === 'sodium' || s.source === 'senta';

/** Money the source says was billed or paid. It is shown beside a fee and never used as one. */
export interface Revenue {
  kind: 'invoiced' | 'collected';
  pence: number;
}

export type ClientState = 'active' | 'archived' | 'prospect';

/** Why the person should look at a client before its fee is used. */
export type Doubt =
  /** The same service is there twice at different prices. */
  | { why: 'service-twice'; service: string }
  /** The same service is there twice at one price, which may be one charge or two. */
  | { why: 'service-repeated'; service: string }
  /** The same service is charged twice at once, at one price each. Both are counted. */
  | { why: 'service-both'; service: string }
  /** The fee for the client is not what those for its services come to. */
  | { why: 'total-differs'; pence: number }
  /** One row gives two fees that do not agree. */
  | { why: 'two-fees'; service: string | null }
  /** Every line of a package or a client has one price, which may be the price of all of it. */
  | { why: 'package-price'; name: string | null }
  /** The service's status is not one Mirror knows, so it may no longer be charged. */
  | { why: 'status-text'; text: string }
  /** A price that could not be read. */
  | { why: 'price-text'; text: string }
  /** A price that is not in pounds. */
  | { why: 'other-money'; text: string }
  /** The price says one period and another column a different one. */
  | { why: 'two-periods'; text: string }
  /** A quantity beside a price that nothing says is for each. */
  | { why: 'quantity'; service: string | null; quantity: number }
  /** What the price is for is written in a way Mirror does not know. */
  | { why: 'basis-text'; text: string }
  /** A discount that could not be read, or could be off any of several fees. */
  | { why: 'discount-text'; text: string }
  /** The fee's own heading says something is already off it, and a discount is there too. */
  | { why: 'discount-off'; text: string }
  /** There is no amount in the column used for a fee, and one in another. */
  | { why: 'other-column'; text: string }
  /** How often it is charged is written in a way Mirror does not know. */
  | { why: 'frequency-text'; text: string }
  /** The source did not answer for this client. */
  | { why: 'not-read' };

/** One client as a source gives it, before anything about Mirror's own clients is known. */
export interface FoundClient {
  /** The same each time this source is read. */
  key: string;
  /** The source's own identifier, as written. */
  externalId: string | null;
  name: string;
  tradingAs: string | null;
  company: string | null;
  /** Nothing was read that would say its number, which is not to say that it has none. */
  companyUnread?: true;
  type: string | null;
  state: ClientState;
  terms: Term[];
  /** Services it is down for, where the source gives no price for them. */
  services: string[];
  revenue: Revenue[];
  doubts: Doubt[];
}

/** What was left out or could not be read, counted for the person. */
export interface Issue {
  kind:
    | 'no-name'
    | 'total-row'
    | 'same-row'
    | 'same-client'
    | 'not-joined'
    | 'zero-fee'
    | 'other-money'
    | 'bad-company'
    | 'bad-day'
    | 'list-moved'
    | 'no-number'
    | 'not-read';
  /** Rows of the file, or names, for finding them. */
  where: string[];
}

export interface Found {
  source: SourceId;
  /** The practice's own account in the source, when it has several. */
  practice: { id: string; name: string } | null;
  clients: FoundClient[];
  issues: Issue[];
  /** Everything there was to read was read. Only then can a missing client mean anything. */
  complete: boolean;
  /** What the person said of a file's prices, which is asked once for each list. */
  read?: PricesSaid;
}

export interface PricesSaid {
  vat: 'exclusive' | 'inclusive' | 'unknown';
  zeroIsFee: boolean;
}

/** A client kept from an import, with who it is in Mirror. */
export interface DirectoryEntry {
  /** The import it came from and its key there. */
  id: string;
  source: string;
  /** All it was found to say. For one left out, only what it takes to know it again. */
  found: FoundClient;
  /** Stands for all that one left out said, where only that tells it from others of its name. */
  mark?: string;
  /** Its own client, though that may be shown as part of another. Null while it is left out. */
  orgKey: string | null;
  /** The person left it out, rather than Mirror because it was archived or a prospect. */
  left?: boolean;
  basis: MatchBasis | 'chosen' | 'new';
  /** The name this import gave the client in Mirror, if it did. */
  label: string | null;
  /** The fee this import last gave, in a form that tells whether it has changed. */
  fee?: string | null;
  /** The fee it had when the person chose not to use it, in the same form. */
  refused?: string | null;
  /** The person counts charges for a usual quantity as part of its fee. */
  expected?: boolean;
  first: number;
  last: number;
  /** When a complete reading first no longer had it. */
  gone: number | null;
}

/** One place clients were read from: a connected account, or a file that can be read again. */
export interface ImportSource {
  id: string;
  source: SourceId;
  /** The software a file came from, when the person said. */
  software: string | null;
  practice: { id: string; name: string } | null;
  first: number;
  last: number;
  clients: number;
  /** What was said of its prices, so that reading it again gives the same fees. */
  read?: PricesSaid;
}
