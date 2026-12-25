import 'fake-indexeddb/auto';
import { agreedValue } from '@mirror/core';
import { expect, it } from 'vitest';
import { ensureClient, openMirrorDB, setFee, setLabel } from '../db.ts';
import { guessRoles } from './columns.ts';
import { readClients } from './read.ts';
import { readSheets } from './sheet.ts';
import { clientTemplate, serviceTemplate } from './templates.ts';

const NOW = Date.UTC(2026, 11, 10);
const opened = async (text: string) => {
  const [sheet] = await readSheets('template.csv', new TextEncoder().encode(text));
  if (!sheet) throw new Error('no sheet');
  return sheet;
};

it('gives a client file that reads back as the same clients and fees', async () => {
  const db = await openMirrorDB('templates');
  for (const k of ['xero.a', 'xero.b']) await ensureClient(db, k, NOW);
  await setLabel(db, 'xero.b', 'Elm, Oak & Co');
  await setFee(db, 'xero.b', 12_050, '2026-12');
  const sheet = await opened(await clientTemplate(db, '2026-12'));
  const { clients } = readClients([{ sheet, roles: guessRoles(sheet) }], {
    source: 'file',
    vat: 'exclusive',
    zeroIsFee: false,
  });
  const elm = clients.find((c) => c.name === 'Elm, Oak & Co');
  expect(agreedValue(elm?.terms ?? [], '2026-12').contracted?.monthlyPence).toBe(12_050);
  expect(clients).toHaveLength(2);
});

it('does not let a client name become a formula in a spreadsheet', async () => {
  const db = await openMirrorDB('templates-formula');
  await ensureClient(db, 'xero.a', NOW);
  await setLabel(db, 'xero.a', '=1+1');
  expect(await clientTemplate(db, '2026-12')).not.toMatch(/,=1/);
});

it('gives a service file whose headings Mirror knows', () => {
  expect(serviceTemplate()).toMatch(/Client ID,Client name,Service,Fee,Billing frequency/);
});
