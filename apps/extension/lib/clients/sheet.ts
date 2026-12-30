import type { Charged } from './columns.ts';

/**
 * Reads a spreadsheet the person chose: comma, semicolon or tab separated text, an Excel workbook,
 * or a zip holding either. The file is read in the page and never leaves it.
 */
export interface Sheet {
  /** The file's name and, for a workbook with several, the sheet's. */
  name: string;
  header: string[];
  rows: string[][];
  /** The row of the file each of `rows` is, counting from 1. */
  lines: number[];
}

export type SheetFault = 'empty' | 'too-large' | 'not-a-sheet' | 'locked';

export class SheetError extends Error {
  constructor(readonly fault: SheetFault) {
    super(fault);
  }
}

const MAX_BYTES = 20_000_000;
/** What a file may unpack to. More than this is not a client list. */
const MAX_UNPACKED = 80_000_000;
const MAX_ROWS = 50_000;
const MAX_COLUMNS = 500;
/** Every row is given a cell for each column, so one very wide row would make all of them wide. */
const MAX_CELLS = 3_000_000;

/** Splits text into rows of cells: quoted cells, doubled quotes, any line ending and a BOM. */
export function parseCsv(text: string, delimiter = ','): string[][] {
  return parseLines(text, delimiter)
    .map((r) => r.cells)
    .filter((r) => r.some((c) => c.trim() !== ''));
}

interface Line {
  cells: string[];
  line: number;
}

function parseLines(text: string, delimiter: string): Line[] {
  const rows: Line[] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startedAt = 1;
  const src = text.replace(/^\uFEFF/, '');
  let cells = 0;
  const endRow = () => {
    cells += row.length + 1;
    if (cells > MAX_CELLS || row.length > 20_000) throw new SheetError('too-large');
    row.push(cell);
    rows.push({ cells: row, line: startedAt });
    row = [];
    cell = '';
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\n' || (ch === '\r' && src[i + 1] !== '\n')) line++;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') {
        i++;
        line++;
      }
      endRow();
      startedAt = line;
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

/** The separator that divides the most rows into the same number of cells, more than one. */
export function delimiterOf(text: string): string {
  const sample = text.slice(0, 50_000);
  let best = { delimiter: ',', score: 0 };
  for (const delimiter of [',', '\t', ';', '|']) {
    const rows = parseCsv(sample, delimiter).slice(0, 30);
    const width = rows[0]?.length ?? 0;
    if (width < 2) continue;
    const score = (rows.filter((r) => r.length === width).length / rows.length) * width;
    if (score > best.score) best = { delimiter, score };
  }
  return best.delimiter;
}

/** Text in UTF-8 or UTF-16, or the older Windows encoding that Excel still saves. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * The header is the first row that has most of the sheet's columns: exports often start with a
 * title, a date or the practice's name.
 */
function asSheet(name: string, all: Line[]): Sheet {
  const filled = (r: Line) => r.cells.filter((c) => c.trim() !== '').length;
  const rows = all.filter((r) => filled(r) > 0);
  if (rows.length > MAX_ROWS) throw new SheetError('too-large');
  const widest = Math.max(0, ...rows.slice(0, 20).map(filled));
  const at = rows.slice(0, 20).findIndex((r) => filled(r) >= Math.max(1, Math.ceil(widest * 0.6)));
  const head = rows[at];
  if (!head || rows.length <= at + 1) throw new SheetError('empty');
  const wide = (r: Line) => r.cells.findLastIndex((c) => c.trim() !== '') + 1;
  const width = rows.slice(at).reduce((most, r) => Math.max(most, wide(r)), 0);
  if (width > MAX_COLUMNS || width * rows.length > MAX_CELLS) throw new SheetError('too-large');
  const header = Array.from({ length: width }, (_, i) =>
    (head.cells[i] ?? '').trim().replace(/\s+/g, ' '),
  );
  const body = rows.slice(at + 1);
  return {
    name,
    header,
    rows: body.map((r) => header.map((_, i) => (r.cells[i] ?? '').trim())),
    lines: body.map((r) => r.line),
  };
}

// ---- Zip, which Excel workbooks also are ----

interface Packed {
  name: string;
  read: () => Promise<Uint8Array>;
}

/** The files in a zip, from the list at its end. Null when it is not a zip. */
function unzip(bytes: Uint8Array): Packed[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22 || view.getUint32(0, true) !== 0x04034b50) return null;
  let end = bytes.length - 22;
  const oldest = Math.max(0, end - 65_535);
  while (end >= oldest && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < oldest) return null;
  let at = view.getUint32(end + 16, true);
  let unpacked = 0;
  const files: Packed[] = [];
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    files.push({
      name,
      read: async () => {
        if (flags & 1) throw new SheetError('locked');
        // A file stored as it is takes up what it takes up, whatever it says of itself.
        unpacked += method === 0 ? packed : size;
        if (unpacked > MAX_UNPACKED) throw new SheetError('too-large');
        if (local + 30 > bytes.length) throw new SheetError('not-a-sheet');
        const from =
          local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        const data = bytes.subarray(from, from + packed);
        if (method === 0) return data;
        if (method !== 8) throw new SheetError('not-a-sheet');
        return inflate(data, size);
      },
    });
  }
  return files;
}

/** Unpacks no more than the file said it would, whatever is really in it. */
async function inflate(data: Uint8Array, size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size);
  let at = 0;
  const reader = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return out.subarray(0, at);
      if (at + value.length > size) throw new SheetError('not-a-sheet');
      out.set(value, at);
      at += value.length;
    }
  } catch {
    throw new SheetError('not-a-sheet');
  } finally {
    reader.cancel().catch(() => {});
  }
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return Object.hasOwn(ENTITY, name) ? (ENTITY[name] as string) : all;
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

interface Tag {
  /** What is written in the tag after its name. */
  tag: string;
  inner: string;
  from: number;
  to: number;
}

/** No tag in a workbook is anywhere near as long. */
const MAX_TAG = 20_000;

/**
 * Each element of this name, in order. `alone` gives the opening tags without what is inside them.
 * The text is gone through once, so a damaged file is refused and not searched over and over.
 */
function* elements(xml: string, name: string, alone = false): Generator<Tag> {
  const open = `<${name}`;
  const close = `</${name}>`;
  for (let from = xml.indexOf(open); from >= 0; from = xml.indexOf(open, from)) {
    const start = from + open.length;
    if (!/[\s/>]/.test(xml[start] ?? '')) {
      from = start;
      continue;
    }
    const end = xml.indexOf('>', start);
    if (end < 0 || end - start > MAX_TAG) throw new SheetError('not-a-sheet');
    const empty = xml[end - 1] === '/';
    const shut = empty || alone ? end + 1 : xml.indexOf(close, end);
    if (shut < 0) throw new SheetError('not-a-sheet');
    const to = empty || alone ? shut : shut + close.length;
    const inner = empty || alone ? '' : xml.slice(end + 1, shut);
    yield { tag: xml.slice(start, empty ? end - 1 : end), inner, from, to };
    from = to;
  }
}
const tagsOf = (xml: string, name: string) => [...elements(xml, name, true)].map((t) => t.tag);
const firstOf = (xml: string, name: string): string => {
  for (const { inner } of elements(xml, name)) return inner;
  return '';
};

/** All the text runs in a cell, without the readings kept beside Japanese text. */
function runs(xml: string): string {
  let kept = '';
  let at = 0;
  for (const { from, to } of elements(xml, 'rPh')) {
    kept += xml.slice(at, from);
    at = to;
  }
  return [...elements(kept + xml.slice(at), 't')].map((t) => unescapeXml(t.inner)).join('');
}
const attribute = (tag: string, name: string) =>
  new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** "C" is 2. */
const columnOf = (ref: string) =>
  [...(/^[A-Z]+/.exec(ref)?.[0] ?? 'A')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Excel's day numbers count from the end of 1899, or from 1904 in some older files. */
function dayFrom(serial: number, from1904: boolean): string {
  const day = Math.floor(serial) + (from1904 ? 1462 : 0);
  return new Date(Date.UTC(1899, 11, 30) + day * 86_400_000).toISOString().slice(0, 10);
}

/** Whether some text is the code of a currency other than the pound, such as "CZK". */
const isCode = (text: string) =>
  text !== 'GBP' && Intl.supportedValuesOf('currency').includes(text);

/**
 * The money an Excel number format shows, when it is not pounds, or "¤" where its sign is one that
 * nothing else here knows. "[$€-2]" shows a euro sign, "[$£-809]" a pound sign, and "[$-809]" only
 * says which country's numbers. "[$ pcm]" is a word beside the number.
 */
function moneyShown(code: string): string | null {
  const signs: { text: string; placed: boolean }[] = [];
  const rest = code.replace(
    /"([^"]*)"|\\(.)|[_*].|\[([^\]]*)\]/gu,
    (_, quoted?: string, escaped?: string, inside?: string) => {
      if (quoted) signs.push({ text: quoted.trim(), placed: false });
      const [, sign = '', place] = /^\$([^-]*)(-.*)?$/u.exec(inside ?? '') ?? [];
      if (sign.trim()) signs.push({ text: sign.trim(), placed: place !== undefined });
      // "_€" leaves a space as wide as a euro sign, and shows none.
      return escaped ?? ' ';
    },
  );
  const irish = signs.some((s) => /^IR£$/i.test(s.text));
  if (!irish && [rest, ...signs.map((s) => s.text)].some(inPounds)) return null;
  for (const text of [...signs.map((s) => s.text), rest]) {
    const other = otherMoney(text);
    if (other) return other;
  }
  const unknown = signs.some(
    ({ text, placed }) => placed || isCode(text) || /^(R|Rs\.?|S?Fr\.?|Dhs?\.?|IR£)$/i.test(text),
  );
  return unknown ? '¤' : null;
}

/** Which cell styles show a number as a date, and which as money that is not pounds. */
function numberStyles(xml: string): { date: boolean; money: string | null }[] {
  const custom = new Map(
    tagsOf(xml, 'numFmt').map((tag) => [
      Number(attribute(tag, 'numFmtId')),
      unescapeXml(attribute(tag, 'formatCode') ?? '').slice(0, 255),
    ]),
  );
  const isDate = (id: number) => {
    if ((id >= 14 && id <= 17) || id === 22) return true;
    const code = (custom.get(id) ?? '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
    return /[dy]/i.test(code) && !/[#0]/.test(code);
  };
  const moneyOf = (id: number) => moneyShown(custom.get(id) ?? '');
  return tagsOf(firstOf(xml, 'cellXfs'), 'xf').map((tag) => {
    const id = Number(attribute(tag, 'numFmtId') ?? 0);
    return { date: isDate(id), money: moneyOf(id) };
  });
}

async function readWorkbook(name: string, files: Packed[]): Promise<Sheet[]> {
  const xml = async (path: string) => {
    const file = files.find((f) => f.name.toLowerCase() === path.toLowerCase());
    return file ? new TextDecoder().decode(await file.read()) : '';
  };
  const book = await xml('xl/workbook.xml');
  const links = await xml('xl/_rels/workbook.xml.rels');
  const targets = new Map(
    tagsOf(links, 'Relationship').map((tag) => [
      attribute(tag, 'Id'),
      attribute(tag, 'Target') ?? '',
    ]),
  );
  const strings = Array.from(elements(await xml('xl/sharedStrings.xml'), 'si'), (s) =>
    runs(s.inner),
  );
  const styles = numberStyles(await xml('xl/styles.xml'));
  const from1904 = tagsOf(book, 'workbookPr').some((tag) =>
    ['1', 'true'].includes(attribute(tag, 'date1904') ?? ''),
  );
  const out: Sheet[] = [];
  const tabs = tagsOf(book, 'sheet').filter(
    (tag) => !/hidden/i.test(attribute(tag, 'state') ?? ''),
  );
  for (const tag of tabs) {
    const target = targets.get(attribute(tag, 'r:id')) ?? '';
    const sheet = await xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const rows: Line[] = [];
    let next = 1;
    for (const { tag: rowTag, inner: cells } of elements(sheet, 'row')) {
      const line = Number(attribute(rowTag, 'r') ?? next);
      next = line + 1;
      const row: string[] = [];
      let column = 0;
      for (const { tag: cellTag, inner } of elements(cells, 'c')) {
        const ref = attribute(cellTag, 'r');
        if (ref) column = columnOf(ref);
        if (column > 2_000) throw new SheetError('too-large');
        const type = attribute(cellTag, 't');
        const value = unescapeXml(firstOf(inner, 'v'));
        let text = value;
        if (type === 's') text = strings[Number(value)] ?? '';
        else if (type === 'inlineStr') text = runs(inner);
        else if (type === 'e') text = '';
        else if (type === 'b') text = value === '1' ? 'Yes' : 'No';
        else if (type !== 'str' && value !== '') {
          const n = Number(value);
          // Sums such as 0.1 + 0.2 are kept with more digits than anyone typed.
          const style = styles[Number(attribute(cellTag, 's') ?? 0)];
          if (Number.isFinite(n))
            text = style?.date
              ? dayFrom(n, from1904)
              : `${style?.money ?? ''}${Number(n.toPrecision(15))}`;
        }
        row[column] = text;
        column++;
      }
      rows.push({ cells: Array.from(row, (c) => c ?? ''), line });
    }
    try {
      const label = unescapeXml(attribute(tag, 'name') ?? '');
      out.push(asSheet(tabs.length > 1 && label ? `${name}, ${label}` : name, rows));
    } catch (error) {
      // A workbook often has an empty tab or two beside the one that matters.
      if (!(error instanceof SheetError) || error.fault !== 'empty') throw error;
    }
  }
  if (out.length === 0) throw new SheetError('empty');
  return out;
}

export async function readSheets(name: string, bytes: Uint8Array, inside = 0): Promise<Sheet[]> {
  if (bytes.length > MAX_BYTES) throw new SheetError('too-large');
  if (bytes.length === 0) throw new SheetError('empty');
  // The older Excel format, and workbooks with a password, are neither text nor a zip.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new SheetError('locked');
  const files = unzip(bytes);
  if (files) {
    if (files.some((f) => f.name === 'xl/workbook.xml')) return readWorkbook(name, files);
    const wanted = files.filter(
      (f) => /\.(csv|txt|tsv|xlsx)$/i.test(f.name) && !/(^|\/)(__MACOSX|\.)/.test(f.name),
    );
    if (inside > 0 || wanted.length === 0 || wanted.length > 20)
      throw new SheetError('not-a-sheet');
    const out: Sheet[] = [];
    for (const f of wanted)
      out.push(...(await readSheets(f.name.split('/').pop() ?? f.name, await f.read(), 1)));
    return out;
  }
  const text = decodeText(bytes);
  if (text.includes('\0') || /^\s*(?:%PDF|<)/.test(text)) throw new SheetError('not-a-sheet');
  return [asSheet(name, parseLines(text, delimiterOf(text)))];
}

/** A sign, code or word for money that is not pounds. */
const OTHER_MONEY =
  /(?!£)\p{Sc}|(?<![\p{L}])(?:USD|EUR|AUD|CAD|NZD|SGD|HKD|CHF|JPY|CNY|INR|ZAR|AED|SEK|NOK|DKK|PLN|CZK|HUF|dollars?|euros?|rupees?|dirhams?|kr|zł|kč)(?![\p{L}])/iu;
/** Codes that are also words or names, unless in capitals. */
const OTHER_CODES =
  /(?<![\p{L}])(?:RON|TRY|THB|ILS|BRL|MXN|KRW|IDR|MYR|PHP|TWD|QAR|KWD|BHD|KES|NGN|GHS|EGP|PKR|LKR|BDT|VND|UAH|RSD|ISK|BGN|RUB)(?![\p{L}])/u;

/** The money a heading or a cell names, such as "$" or "EUR". Null when it names none but pounds. */
export const otherMoney = (text: string): string | null =>
  (OTHER_MONEY.exec(text) ?? OTHER_CODES.exec(text))?.[0] ?? null;

/** Whether some text names pounds. */
export const inPounds = (text: string): boolean =>
  /£|(?<!\p{L})(GBP|sterling)(?!\p{L})/iu.test(text);

/** Words beside which a currency is written in a heading. */
const OF_MONEY =
  /^(fees?|prices?|amounts?|costs?|charges?|totals?|values?|rates?|revenue|turnover|sales|invoiced|billed|paid|collected|received|income|monthly|annual|yearly|quarterly|weekly|per|pcm|pm|pa|month|year|annum|quarter|week|net|gross|or|and)$/i;

/**
 * The money a heading says its column is in. A word such as "Euro" counts where a currency would be
 * written, and not in "Euro VAT return monthly fee", which is a service.
 */
export function headedIn(heading: string): string | null {
  const sign = /(?!£)\p{Sc}/u.exec(heading)?.[0];
  if (sign) return sign;
  const bracketed = [...heading.matchAll(/[([]([^)\]]*)[)\]]/g)].map(([, inside = '']) => inside);
  for (const inside of bracketed) {
    const other = otherMoney(inside);
    if (other) return other;
  }
  const words = heading.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const at = words.findIndex((word, i) => {
    if (!otherMoney(word)) return false;
    const [before, after] = [words[i - 1], words[i + 1]];
    return (
      after === undefined ||
      OF_MONEY.test(after) ||
      (before !== undefined && (OF_MONEY.test(before) || /^in$/i.test(before)))
    );
  });
  return at < 0 ? null : (words[at] as string);
}

/** An amount, with what the cell says beside it. */
export interface Price {
  pence: number;
  /** How often it is charged or what it is for, when the cell says. */
  every: Charged | null;
  /** Whether it has VAT in it, when the cell says. */
  vat: 'exclusive' | 'inclusive' | null;
}

const PERIODS: [Charged, RegExp][] = [
  ['monthly', /^((calendar )?month(ly)?|months|mth(ly)?|mo|pcm|pm|p m|p c m|1 month)$/],
  ['annual', /^(year(ly)?|annual(ly)?|annum|yr(ly)?|pa|p a|12 months)$/],
  ['quarterly', /^(quarter(ly)?|qtr(ly)?|pq|p q|3 months)$/],
  ['weekly', /^(week(ly)?|wk|pw|p w)$/],
  ['one-off', /^((one|1) (off|time)|once|oneoff|onetime|ad hoc|adhoc|single)$/],
  ['hour', /^(hour(ly)?|hrs?|ph|time|time (and )?materials?)$/],
  ['day', /^(day|daily)$/],
  ['unit', /^(unit|each|item|employee|payslip)$/],
];

/** "Quarterly", "per month", "Hourly rate" or "One off". Null when it is none Mirror knows. */
export function readCharged(text: string): Charged | null {
  const w = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(per|a|an|each|every) (?=.)/, '')
    .replace(/(?<=.) (rate|fee|price|basis|based|billing|charges?)$/, '');
  return PERIODS.find(([, r]) => r.test(w))?.[0] ?? null;
}

/** Reads "£1,200.50", "£90 pcm", "£1,200 a year + VAT" or "1.200,50". Null when not an amount in pounds. */
export function parsePrice(text: string): Price | null {
  // Never taken for pounds, and never changed into them: no rate is known here.
  if (otherMoney(text)) return null;
  const [, amount = '', after = ''] =
    /^(?:GBP|[£\s\u00a0])*(\d[\d.,\s\u00a0]*)(.*)$/is.exec(text.trim()) ?? [];
  let s = amount.replace(/[\s\u00a0]/g, '');
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{2}$/.test(s)) s = s.replace(',', '.');
  else if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^\d{1,9}(\.\d+)?$/.test(s)) return null;
  // Nothing said of a price is this long, and a note or an address can be.
  const beside = after.replace(/\s+/g, ' ');
  if (beside.length > 80) return null;
  const vat = /\(?\s*(\+|plus|ex\w*\.?|inc\w*\.?)?(?:\s*(?:of|the))?\s*vat\b\.?\s*\)?/i;
  const [, how] = vat.exec(beside) ?? [];
  const rest = beside
    .replace(vat, ' ')
    .replace(/^\s*(GBP|£)/i, '')
    .trim();
  const every = rest ? readCharged(rest) : null;
  // Anything else beside a number means it is not simply a price.
  if (rest && !every) return null;
  return {
    pence: Math.round(Number(s) * 100),
    every,
    vat: how ? (/^inc/i.test(how) ? 'inclusive' : 'exclusive') : null,
  };
}

/** The amount alone, in pence. */
export const parseMoney = (text: string): number | null => parsePrice(text)?.pence ?? null;

/** "2026-12-24" from the ways a UK export writes a day. Null when it is not one. */
export function parseDay(text: string): string | null {
  const s = text.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ]|$)/.exec(s);
  const uk = /^(\d{1,2})[/.\- ](\d{1,2}|[A-Za-z]{3,9})[/.\- ](\d{4}|\d{2})(?:[T ,]|$)/.exec(s);
  const short = [
    'jan',
    'feb',
    'mar',
    'apr',
    'may',
    'jun',
    'jul',
    'aug',
    'sep',
    'oct',
    'nov',
    'dec',
  ];
  let [y, m, d] = [0, 0, 0];
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (uk) {
    const month = uk[2] as string;
    d = Number(uk[1]);
    m = /\d/.test(month) ? Number(month) : short.indexOf(month.slice(0, 3).toLowerCase()) + 1;
    y = Number(uk[3]) + ((uk[3] as string).length === 2 ? 2000 : 0);
  } else return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
}
