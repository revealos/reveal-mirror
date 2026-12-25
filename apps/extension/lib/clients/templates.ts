import type { MirrorDB } from '../db.ts';
import { clientLinks, clientRef, feesByClient } from '../db.ts';
import { csvCell } from '../report.ts';

const sheet = (rows: (string | null)[][]) =>
  `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

/** Every client Mirror knows, ready for names and fees to be filled in. */
export async function clientTemplate(db: MirrorDB, month: string): Promise<string> {
  const links = await clientLinks(db);
  const all = await db.getAll('clients');
  const fees = await feesByClient(db, month);
  const rows = all
    .filter((c) => !links.has(c.orgKey))
    .sort((a, b) => a.ref - b.ref)
    .map((c) => {
      const fee = fees.get(c.orgKey);
      const label = c.label ?? all.find((x) => x.label && links.get(x.orgKey) === c.orgKey)?.label;
      return [
        clientRef(c.ref),
        label ?? null,
        null,
        null,
        fee === undefined ? null : (fee / 100).toFixed(2),
      ];
    });
  return sheet([['Client ID', 'Client name', 'Company number', 'Status', 'Monthly fee'], ...rows]);
}

/** A line for each service, to go with a client file or by itself. */
export const serviceTemplate = () =>
  sheet([
    [
      'Client ID',
      'Client name',
      'Service',
      'Fee',
      'Billing frequency',
      'Fee basis',
      'Quantity',
      'Start date',
      'End date',
    ],
  ]);
