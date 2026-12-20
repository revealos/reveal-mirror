// Reads fees from a spreadsheet the user chooses. The file is read in the page and never leaves it.
import { clientRef } from './db.ts';

/** Splits CSV text into rows of cells: quoted cells, doubled quotes, CRLF and a leading BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Reads "£1,200.50" or "1200" as pence; null for anything else. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[£,\s]/g, '').replace(/^GBP/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

/** Lower case, "&" as "and", no punctuation and no trailing company suffix. */
export function normaliseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(ltd|limited|llp|plc|co uk)\s*$/, '')
    .trim()
    .replace(/\s+/g, ' ');
}

export interface ImportClient {
  orgKey: string;
  ref: number;
  label?: string;
}

export interface FeeLine {
  /** Row number in the file, counting the header as row 1. */
  row: number;
  /** What identified the client in the file, as written. */
  text: string;
  /** Monthly fee in pence, or null when the row had no usable amount. */
  feePence: number | null;
  /** The matched client, or null when the user must choose. */
  orgKey: string | null;
}

export interface FeeSheet {
  lines: FeeLine[];
  /** How fees in the file were read, such as "annual fees, divided by 12". */
  basis: string;
  /** Set when the file could not be read at all. */
  error?: string;
}

const NAME_HEADER = /client|name|customer|business|company|organi[sz]ation/i;
const FEE_HEADER = /fee|amount|price|charge|£|value/i;

/**
 * Reads a sheet with a header row, a column naming the client (as "Client 007" or by the name
 * given in Mirror) and a fee column. Fees headed annual, yearly or quarterly become monthly.
 */
export function readFeeSheet(text: string, clients: readonly ImportClient[]): FeeSheet {
  const rows = parseCsv(text);
  const header = rows[0];
  if (!header || rows.length < 2) {
    return { lines: [], basis: '', error: 'The file has no rows below a header.' };
  }
  const feeCols = header.flatMap((h, i) => (FEE_HEADER.test(h) ? [i] : []));
  const feeCol = feeCols.find((i) => /month|pcm|p\.?m\.?\b/i.test(header[i] ?? '')) ?? feeCols[0];
  if (feeCol === undefined) {
    return { lines: [], basis: '', error: 'No column is headed fee, amount or price.' };
  }
  const nameCols = header.flatMap((h, i) => (i !== feeCol && NAME_HEADER.test(h) ? [i] : []));
  if (nameCols.length === 0) {
    return { lines: [], basis: '', error: 'No column is headed client, name or business.' };
  }
  const feeHeader = header[feeCol] ?? '';
  const [divisor, basis] = /annual|year|p\.?a\.?\b/i.test(feeHeader)
    ? [12, 'annual fees, divided by 12']
    : /quarter/i.test(feeHeader)
      ? [3, 'quarterly fees, divided by 3']
      : [1, 'monthly fees'];

  const byRef = new Map(clients.map((c) => [c.ref, c.orgKey]));
  const byName = new Map<string, string | null>();
  for (const c of clients) {
    if (!c.label) continue;
    const key = normaliseName(c.label);
    // Two clients with the same name cannot be told apart.
    byName.set(key, byName.has(key) ? null : c.orgKey);
  }
  const match = (value: string): string | null => {
    const ref = /^client\s*0*(\d+)$/i.exec(value.trim());
    if (ref) return byRef.get(Number(ref[1])) ?? null;
    return byName.get(normaliseName(value)) ?? null;
  };

  const lines = rows.slice(1).map((cells, i): FeeLine => {
    const values = nameCols.map((c) => (cells[c] ?? '').trim()).filter(Boolean);
    const orgKey = values.map(match).find((k) => k !== null) ?? null;
    const amount = parseAmount(cells[feeCol] ?? '');
    return {
      row: i + 2,
      text: values.join(' · ') || `Row ${i + 2}`,
      feePence: amount === null ? null : Math.round(amount / divisor),
      orgKey,
    };
  });
  return { lines, basis };
}

/** A sheet listing every client, ready to fill in and import. */
export function feeTemplateCsv(
  clients: readonly ImportClient[],
  fees: ReadonlyMap<string, number>,
  cell: (value: string | null) => string,
): string {
  const lines = [
    ['Client', 'Name', 'Monthly fee'],
    ...[...clients]
      .sort((a, b) => a.ref - b.ref)
      .map((c) => {
        const fee = fees.get(c.orgKey);
        return [
          clientRef(c.ref),
          c.label ?? null,
          fee === undefined ? null : (fee / 100).toFixed(2),
        ];
      }),
  ];
  return `${lines.map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}
