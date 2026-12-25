import { isSentaList, type SentaList } from '../net/senta.ts';
import { guessRoles, type Role } from './columns.ts';
import type { ImportSource } from './found.ts';
import { readCharged, type Sheet } from './sheet.ts';

/**
 * Senta gives a saved list as rows named by the list's own column titles, which each practice sets.
 * So it is read as a spreadsheet is: Mirror works out the columns and the person confirms them.
 * Senta's description of its answers shows its internal names in one place and the titles in
 * another, so both are taken.
 */
const TITLES: Record<string, string> = {
  _id: 'Client ID',
  title: 'Client name',
  clientstate: 'Status',
  clienttype: 'Type',
  businessarea: 'Business area',
  paymentmethod: 'Payment method',
  fees: 'Accounting fees',
  companynumber: 'Company number',
};
/** A number Senta's description gives for each client and does not explain. It is not a fee. */
const UNEXPLAINED = new Set(['total']);
const MAX_ROWS = 50_000;
const MAX_COLUMNS = 500;
const MAX_CELL = 2_000;

const cell = (value: unknown): string | null => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string') return value.trim().slice(0, MAX_CELL);
  // Addresses and contacts, which Mirror has no use for.
  return null;
};

export function sentaSheet(docs: readonly unknown[], list: SentaList): Sheet {
  const columns = new Map<string, number>();
  const rows: string[][] = [];
  const lines: number[] = [];
  docs.slice(0, MAX_ROWS).forEach((doc, i) => {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return;
    const row: string[] = [];
    for (const [name, value] of Object.entries(doc)) {
      const text = cell(value);
      if (text === null || UNEXPLAINED.has(name)) continue;
      let at = columns.get(name);
      if (at === undefined) {
        if (columns.size >= MAX_COLUMNS) continue;
        at = columns.size;
        columns.set(name, at);
      }
      row[at] = text;
    }
    if (!row.some(Boolean)) return;
    rows.push(row);
    lines.push(i + 1);
  });
  const names = [...columns.keys()];
  return {
    name: list.practice,
    header: names.map((n) => {
      const title = TITLES[n];
      return title && !names.includes(title) ? title : n;
    }),
    rows: rows.map((r) => names.map((_, i) => r[i] ?? '')),
    lines,
  };
}

/** Senta's "Payment method" says how often a fee is paid, where practices leave it as it comes. */
export function sentaRoles(sheet: Sheet): Role[] {
  const roles = guessRoles(sheet);
  if (roles.some((r) => r.is === 'frequency' && r.service === null)) return roles;
  const at = sheet.header.findIndex((h) => /^payment (method|frequency)$/i.test(h.trim()));
  const said = sheet.rows.map((r) => r[at] ?? '').filter(Boolean);
  if (at < 0 || said.length === 0 || said.some((v) => readCharged(v) === null)) return roles;
  return roles.map((r, i) => (i === at ? { is: 'frequency', service: null } : r));
}

/** The practice an import is known by, which is also what it takes to read it again. */
export const sentaPractice = (l: SentaList) => ({
  id: `${l.practice}/${l.view}`,
  name: l.practice,
});

export function sentaListOf(source: ImportSource | null): SentaList | null {
  const [practice = '', view = ''] = source?.practice?.id.split('/') ?? [];
  const list = { practice, view };
  return isSentaList(list) ? list : null;
}

export const sentaAddress = (l: SentaList) => `https://${l.practice}.senta.co/c/l/${l.view}`;

/** The import this list has already been brought in by, if it has. */
export const sentaSource = (
  sources: readonly ImportSource[],
  list: SentaList | null,
): ImportSource | null =>
  sources.find((s) => list && s.source === 'senta' && s.practice?.id === sentaPractice(list).id) ??
  null;
