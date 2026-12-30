import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  delimiterOf,
  headedIn,
  otherMoney,
  parseCsv,
  parseDay,
  parseMoney,
  parsePrice,
  readCharged,
  readSheets,
  SheetError,
} from './sheet.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);

/** A zip with a central list, packed as Excel packs it. */
export function zip(files: Record<string, string | Uint8Array>): Uint8Array {
  const parts: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const raw = typeof body === 'string' ? utf8(body) : body;
    const packed = new Uint8Array(deflateRawSync(raw));
    const title = utf8(name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, 8, true);
    local.setUint32(18, packed.length, true);
    local.setUint32(22, raw.length, true);
    local.setUint16(26, title.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(10, 8, true);
    entry.setUint32(20, packed.length, true);
    entry.setUint32(24, raw.length, true);
    entry.setUint16(28, title.length, true);
    entry.setUint32(42, at, true);
    parts.push(new Uint8Array(local.buffer), title, packed);
    list.push(new Uint8Array(entry.buffer), title);
    at += 30 + title.length + packed.length;
  }
  const size = list.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, list.length / 2, true);
  end.setUint16(10, list.length / 2, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  const all = [...parts, ...list, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of all) {
    out.set(p, to);
    to += p.length;
  }
  return out;
}

export const workbook = (sheet: string, strings: string[] = []) =>
  zip({
    'xl/workbook.xml':
      '<workbook><sheets><sheet name="Clients" sheetId="1" r:id="rId1"/><sheet name="Old" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="worksheets/sheet2.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join('')}</sst>`,
    'xl/styles.xml':
      '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
  });

describe('text files', () => {
  it('reads quotes, line breaks inside cells, and any line ending', () => {
    expect(parseCsv('a,"b ""x"", y"\r\n"line\none",2\r3,4')).toEqual([
      ['a', 'b "x", y'],
      ['line\none', '2'],
      ['3', '4'],
    ]);
  });
  it('finds the separator', () => {
    expect(delimiterOf('Client;Fee\nOak, Ash & Co;100\nElm;200')).toBe(';');
    expect(delimiterOf('Client\tFee\nOak, Ash\t100')).toBe('\t');
    expect(delimiterOf('Client,Fee\nOak,100')).toBe(',');
  });
  it('steps over a title and says which row of the file each line was', async () => {
    const [sheet] = await readSheets(
      'a.csv',
      utf8('Client report\n\nClient,Fee,Status\nOak,10,Active\n\nElm,20,Active\n'),
    );
    expect(sheet?.header).toEqual(['Client', 'Fee', 'Status']);
    expect(sheet?.lines).toEqual([4, 6]);
  });
  it('reads UTF-16 and the older Windows encoding', async () => {
    const wide = new Uint8Array([
      0xff,
      0xfe,
      ...[...'A,B\n1,2'].flatMap((c) => [c.charCodeAt(0), 0]),
    ]);
    expect((await readSheets('w.csv', wide))[0]?.rows).toEqual([['1', '2']]);
    const old = new Uint8Array([
      ...utf8('Client,Fee\nCaf'),
      0xe9,
      ...utf8(','),
      0xa3,
      ...utf8('5'),
    ]);
    expect((await readSheets('o.csv', old))[0]?.rows).toEqual([['Café', '£5']]);
  });
  it.each([
    ['nothing', new Uint8Array(), 'empty'],
    ['only headings', utf8('Client,Fee\n'), 'empty'],
    ['a PDF', utf8('%PDF-1.7 etc'), 'not-a-sheet'],
    ['a web page', utf8('<html><table></table>'), 'not-a-sheet'],
    ['the old Excel format', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'locked'],
    ['a zip of pictures', zip({ 'a.png': 'x' }), 'not-a-sheet'],
  ])('refuses %s', async (_, bytes, fault) => {
    await expect(readSheets('x', bytes)).rejects.toMatchObject({ fault });
    await expect(readSheets('x', bytes)).rejects.toBeInstanceOf(SheetError);
  });
});

describe('Excel workbooks and zips', () => {
  it('reads shared text, typed text, numbers, dates and gaps, and leaves out hidden sheets', async () => {
    const bytes = workbook(
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Start date</t></is></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3"><v>120.30000000000001</v></c><c r="C3" s="1"><v>46023</v></c></row>' +
        '<row r="4"><c r="A4" t="str"><v>Elm</v></c><c r="C4" s="1"/></row>',
      ['Client', 'Fee', 'Oak &amp; Ash'],
    );
    const [sheet, ...others] = await readSheets('book.xlsx', bytes);
    expect(others).toEqual([]);
    expect(sheet).toMatchObject({
      name: 'book.xlsx',
      header: ['Client', 'Fee', 'Start date'],
      rows: [
        ['Oak & Ash', '120.3', '2026-01-01'],
        ['Elm', '', ''],
      ],
      lines: [3, 4],
    });
  });
  it('keeps the currency a cell is shown in, which Excel holds apart from the number', async () => {
    const cases: [format: string, shown: string][] = [
      ['[$€-2] #,##0.00', '€500'],
      ['&quot;$&quot;#,##0', '$500'],
      ['[$USD] #,##0', 'USD500'],
      ['[$£-809]#,##0.00', '500'],
      ['[$-809]dd/mm/yyyy', '1901-05-14'],
      ['[Red]\\$#,##0', '$500'],
      ['[$kr-41D]\\ #,##0', 'kr500'],
      ['[$EUR]General', 'EUR500'],
      ['[$SAR]\\ #,##0', '¤500'],
      ['[$GBP] #,##0', '500'],
      ['[$£]#,##0.00[$ pcm]', '500'],
      ['[$£/month]#,##0', '500'],
      ['[$GBP £]#,##0.00', '500'],
      ['[$Sterling] #,##0', '500'],
      ['0[$ payslips]', '500'],
      ['_-* #,##0.00\\ _€_-;\\-* #,##0.00\\ _€_-', '500'],
      ['_-[$£-809]* #,##0.00_-;_-@_-', '500'],
      ['&quot;R&quot;\\ #,##0.00', '¤500'],
      ['&quot;Fr.&quot;\\ #,##0.00', '¤500'],
      ['&quot;MUR&quot; #,##0', '¤500'],
      ['&quot;IR£&quot; #,##0', '¤500'],
      ['#,##0 &quot;VAT&quot;', '500'],
    ];
    const formats = cases.map(([format]) => format);
    const book = zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/styles.xml': `<styleSheet><numFmts>${formats
        .map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${f}"/>`)
        .join('')}</numFmts><cellXfs><xf numFmtId="0"/>${formats
        .map((_, i) => `<xf numFmtId="${164 + i}"/>`)
        .join('')}</cellXfs></styleSheet>`,
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>Fee</v></c></row>${[
        '',
        ...formats,
      ]
        .map((_, i) => `<row r="${i + 2}"><c r="A${i + 2}" s="${i}"><v>500</v></c></row>`)
        .join('')}</sheetData></worksheet>`,
    });
    const [sheet] = await readSheets('a.xlsx', book);
    expect(sheet?.rows.flat()).toEqual(['500', ...cases.map(([, shown]) => shown)]);
  });
  it('reads every sheet in a zip', async () => {
    const sheets = await readSheets(
      'export.zip',
      zip({
        'clients.csv': 'Client,Type\nOak,Company',
        'x/contacts.csv': 'Name,Email\nA,b',
        'read.pdf': 'x',
      }),
    );
    expect(sheets.map((s) => s.name)).toEqual(['clients.csv', 'contacts.csv']);
  });
  it('refuses a file that unpacks to more than it says', async () => {
    const bytes = zip({ 'a.csv': `Client,Fee\n${'Oak,1\n'.repeat(5000)}` });
    const view = new DataView(bytes.buffer);
    let at = bytes.length - 22;
    at = view.getUint32(at + 16, true);
    view.setUint32(at + 24, 10, true);
    await expect(readSheets('b.zip', bytes)).rejects.toMatchObject({ fault: 'not-a-sheet' });
  });
});

describe('amounts and days', () => {
  it.each([
    ['£1,200.50', 120_050],
    ['1200', 120_000],
    ['£90 pcm', 9_000],
    ['1.200,50', 120_050],
    ['90 + VAT', 9_000],
    ['GBP 12.34', 1_234],
    ['0', 0],
    ['', null],
    ['(50.00)', null],
    ['-50', null],
    ['POA', null],
    ['12 March', null],
    ['1,23', 123],
  ])('reads %s', (text, pence) => expect(parseMoney(text)).toBe(pence));
  it.each([
    ['01/04/2026', '2026-04-01'],
    ['1 Apr 2026', '2026-04-01'],
    ['2026-04-01T00:00:00Z', '2026-04-01'],
    ['13/04/26', '2026-04-13'],
    ['04/13/2026', null],
    ['31/02/2026', null],
    ['soon', null],
  ])('reads %s', (text, day) => expect(parseDay(text)).toBe(day));
});

describe('what is written beside an amount', () => {
  it('reads the period and VAT, and nothing that is not a price', () => {
    const read = (t: string) => {
      const p = parsePrice(t);
      return p && [p.pence, p.every, p.vat];
    };
    expect(read('£1,200.50')).toEqual([120_050, null, null]);
    expect(read('£90 pcm')).toEqual([9_000, 'monthly', null]);
    expect(read('£1200/yr')).toEqual([120_000, 'annual', null]);
    expect(read('£1,200 per annum + VAT')).toEqual([120_000, 'annual', 'exclusive']);
    expect(read('£120 (inc. VAT) a month')).toEqual([12_000, 'monthly', 'inclusive']);
    expect(read('GBP 90 per hour')).toEqual([9_000, 'hour', null]);
    expect(read('1.200,50')).toEqual([120_050, null, null]);
    for (const t of ['100 - 200', '01/04/2026', '10%', 'from £50', '£90 for payroll', '-50'])
      expect([t, read(t)]).toEqual([t, null]);
  });
  it.each([
    '$500',
    '€500',
    '500 €',
    '500 € a month',
    '1.200,50 €',
    'US$500',
    '500 USD',
    'EUR 500',
    '¥500',
  ])('does not take %s for pounds', (text) => {
    expect(parsePrice(text)).toBeNull();
    expect(otherMoney(text)).not.toBeNull();
  });
  it('does not take pounds for anything else', () => {
    for (const t of ['£500', 'GBP 500', '500', '£90 pcm + VAT', 'Neuro Clinic', 'Fee (£)'])
      expect([t, otherMoney(t)]).toEqual([t, null]);
  });
  it('knows a period however it is said', () => {
    expect(
      ['Per calendar month', 'Hourly rate', 'One-off', 'per payslip', 'Fortnightly'].map(
        readCharged,
      ),
    ).toEqual(['monthly', 'hour', 'one-off', 'unit', null]);
  });
});

describe('a file that would keep the page busy', () => {
  const book = {
    'xl/workbook.xml': '<workbook><sheets><sheet name="A" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  };
  it('has long runs of spaces read as one', () => {
    const started = performance.now();
    for (const gap of [' ', '\n', '\u00a0'])
      expect(parsePrice(`12 High Street${gap.repeat(20_000)}London`)).toBeNull();
    expect(parsePrice(`£90${' '.repeat(20_000)}a month`)?.every).toBe('monthly');
    expect(performance.now() - started).toBeLessThan(2_000);
  });
  it.each([
    ['xl/sharedStrings.xml', '<si>'],
    ['xl/worksheets/sheet1.xml', '<row>'],
    ['xl/worksheets/sheet1.xml', '<row '],
    ['xl/styles.xml', '<numFmt '],
  ])('is refused when %s never closes %s', async (part, open) => {
    const started = performance.now();
    const bytes = zip({ ...book, [part]: open.repeat(80_000) });
    await expect(readSheets('a.xlsx', bytes)).rejects.toMatchObject({ fault: 'not-a-sheet' });
    expect(performance.now() - started).toBeLessThan(2_000);
  });
  it('keeps the place of an empty piece of shared text', async () => {
    const bytes = zip({
      ...book,
      'xl/sharedStrings.xml':
        '<sst><si><t>Client</t></si><si/><si><r><t>Oak</t></r><r><t xml:space="preserve"> Ltd</t></r><rPh sb="0"><t>x</t></rPh></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<sheetData><row><c t="s"><v>0</v></c></row><row><c t="s"><v>2</v></c></row></sheetData>',
    });
    expect((await readSheets('a.xlsx', bytes))[0]).toMatchObject({
      header: ['Client'],
      rows: [['Oak Ltd']],
    });
  });
});

describe('a file that would fill the memory', () => {
  it('is refused when one row is very wide', async () => {
    const rows = [...Array.from({ length: 3_000 }, () => 'Oak,10'), `Elm${',1'.repeat(5_000)}`];
    await expect(readSheets('a.csv', utf8(`Client,Fee\n${rows.join('\n')}`))).rejects.toMatchObject(
      {
        fault: 'too-large',
      },
    );
  });
  it('is read when the extra cells are empty', async () => {
    const [sheet] = await readSheets('a.csv', utf8(`Client,Fee\nOak,10${','.repeat(900)}`));
    expect(sheet?.header).toEqual(['Client', 'Fee']);
  });
});

describe('the money a heading names', () => {
  it('is found in brackets, closed or not', () => {
    for (const h of ['Fee (EUR)', 'Fee [per month, EUR]', 'Fee (EUR', 'Fee (monthly (EUR))'])
      expect([h, headedIn(h)]).toEqual([h, 'EUR']);
  });
  it('is quick on a long heading', () => {
    const start = performance.now();
    for (const piece of ['(', '[', '"', 'euro ']) headedIn(piece.repeat(200_000));
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});
