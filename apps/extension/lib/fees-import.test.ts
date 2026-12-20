import { describe, expect, it } from 'vitest';
import {
  feeTemplateCsv,
  normaliseName,
  parseAmount,
  parseCsv,
  readFeeSheet,
} from './fees-import.ts';
import { csvCell } from './report.ts';

const clients = [
  { orgKey: 'xero.a', ref: 1, label: 'Harbour Bakery Ltd' },
  { orgKey: 'xero.b', ref: 2, label: 'Kiln & Co' },
  { orgKey: 'xero.c', ref: 3 },
  { orgKey: 'xero.d', ref: 4, label: 'Twin' },
  { orgKey: 'xero.e', ref: 5, label: 'twin' },
];

describe('parseCsv', () => {
  it('handles quotes, commas, doubled quotes, CRLF and a byte order mark', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\nlast,\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['last', ''],
    ]);
  });

  it('keeps line breaks inside quoted cells', () => {
    expect(parseCsv('a\n"two\nlines"')).toEqual([['a'], ['two\nlines']]);
  });
});

describe('parseAmount and normaliseName', () => {
  it('reads amounts as pence', () => {
    expect(parseAmount('£1,200.50')).toBe(120_050);
    expect(parseAmount(' 450 ')).toBe(45_000);
    expect(parseAmount('GBP 90')).toBe(9_000);
    expect(parseAmount('n/a')).toBeNull();
    expect(parseAmount('-50')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });

  it('compares names loosely', () => {
    expect(normaliseName('Harbour Bakery Ltd.')).toBe(normaliseName('harbour  bakery'));
    expect(normaliseName('Kiln & Co')).toBe(normaliseName('Kiln and Co'));
  });
});

describe('readFeeSheet', () => {
  it('matches by reference or by the name given in Mirror', () => {
    const sheet = readFeeSheet(
      [
        'Client,Monthly fee',
        'Client 003,£300',
        'harbour bakery,450',
        'Kiln and Co Limited,"1,200.00"',
        'Someone else,100',
        'Twin,80',
        'Client 099,10',
        'Client 001,',
      ].join('\n'),
      clients,
    );
    expect(sheet.basis).toBe('monthly fees');
    expect(sheet.lines.map((l) => [l.row, l.orgKey, l.feePence])).toEqual([
      [2, 'xero.c', 30_000],
      [3, 'xero.a', 45_000],
      [4, 'xero.b', 120_000],
      [5, null, 10_000],
      [6, null, 8_000],
      [7, null, 1_000],
      [8, 'xero.a', null],
    ]);
  });

  it('turns annual and quarterly fees into monthly ones', () => {
    expect(readFeeSheet('Name,Annual fee\nClient 1,1200', clients)).toMatchObject({
      basis: 'annual fees, divided by 12',
      lines: [{ orgKey: 'xero.a', feePence: 10_000 }],
    });
    expect(readFeeSheet('Business,Quarterly fee\nClient 2,300', clients).lines[0]?.feePence).toBe(
      10_000,
    );
  });

  it('prefers a monthly fee column and tries every name column', () => {
    const sheet = readFeeSheet(
      'Code,Company,Annual fee,Fee per month\nX1,Kiln & Co,2400,190',
      clients,
    );
    expect(sheet.basis).toBe('monthly fees');
    expect(sheet.lines[0]).toMatchObject({ orgKey: 'xero.b', feePence: 19_000, text: 'Kiln & Co' });
  });

  it('explains files it cannot use', () => {
    expect(readFeeSheet('', clients).error).toMatch(/no rows/);
    expect(readFeeSheet('Client,Notes\nClient 1,x', clients).error).toMatch(/fee/);
    expect(readFeeSheet('Code,Fee\nX,1', clients).error).toMatch(/client/);
  });
});

describe('feeTemplateCsv', () => {
  it('lists every client and reads back in unchanged', () => {
    const fees = new Map([['xero.b', 12_345]]);
    const csv = feeTemplateCsv(clients, fees, csvCell);
    expect(csv.split('\r\n')[0]).toBe('Client,Name,Monthly fee');
    expect(csv).toContain('Client 002,Kiln & Co,123.45');
    const back = readFeeSheet(csv, clients);
    expect(back.lines.find((l) => l.orgKey === 'xero.b')?.feePence).toBe(12_345);
    expect(back.lines.filter((l) => l.orgKey !== null)).toHaveLength(5);
  });
});
