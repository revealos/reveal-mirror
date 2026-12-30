import { companyNumber, type Frequency } from '@mirror/core';
import { guessService } from './services.ts';
import { headedIn, inPounds, otherMoney, parseDay, parseMoney, type Sheet } from './sheet.ts';

/**
 * What each column of a sheet holds. Mirror works out what it can from the headings and a look at
 * the values, and the person confirms or changes it. No provider publishes the headings its export
 * uses, so none is assumed: a sheet from any of them is read in this one way.
 */
export const PLAIN_ROLES = [
  'client-name',
  'first-name',
  'last-name',
  'client-id',
  'company',
  'trading',
  'client-type',
  'client-status',
  'service',
  'service-list',
  'service-status',
  'package',
  'basis',
  'quantity',
  'discount',
  'vat',
  'from',
  'to',
  'invoiced',
  'collected',
] as const;
export type PlainRole = (typeof PLAIN_ROLES)[number];

/** How often an amount is charged, or what it is charged for each of. */
export type Charged = Frequency | 'hour' | 'day' | 'unit';

export type Role =
  | { is: 'skip' }
  | { is: PlainRole }
  /**
   * An amount charged. `service` is set when the column is for one service. `every` is null when
   * another column says how often, or when nothing does and the person must.
   */
  | { is: 'fee'; service: string | null; every: Charged | null }
  /** How often the fee for the same service is charged. */
  | { is: 'frequency'; service: string | null };

export const SKIP: Role = { is: 'skip' };

export interface MappedSheet {
  sheet: Sheet;
  roles: readonly Role[];
}

/** "Client 007", as Mirror writes it. */
export const MIRROR_REF = /^client\s*0*(\d+)$/i;

const key = (header: string) =>
  header
    .replace(/\+\s*VAT\b/gi, ' ex VAT')
    .replace(/\/\s*(month|mth|year|yr|annum|quarter|qtr|week|wk|hour|hr|day)\b/gi, ' per $1')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9£%]+/g, ' ')
    .trim()
    // "Monthly total" and "Total per month" are of fees.
    .replace(/^((?:annual|yearly|quarterly|monthly|weekly) )total$/, 'total $1fee')
    .replace(
      /^total (?:annual|yearly|quarterly|monthly|weekly|per (?:month|year|annum|quarter|week))$/,
      '$& fee',
    );

/** Headings, most telling first. A column takes the first that fits and that no other has taken. */
const HEADINGS: [PlainRole, RegExp][] = [
  [
    'company',
    /^(company|registered|registration|crn|ch)( registration| reg| house)?( no| number| num| ref)?$|^crn$|companies house (no|number)|company (reg|registration)/,
  ],
  [
    'client-id',
    /^(id|code|ref|reference)$|^(system )?(client|customer|contact|account)( system)? (id|code|ref|reference|no|number)$|^(internal|external|unique) (id|ref|reference|code)$|^(client|customer) (internal )?reference$/,
  ],
  ['trading', /^trad(ing|es) (as|name)$|^t a$|^trading$/],
  ['client-type', /^(client|entity|company|business|legal)? ?(type|structure)$|^client sub ?type$/],
  ['client-status', /^(client |customer |account )?(status|state)$/],
  ['service-status', /^service (status|state)$/],
  ['service-list', /^services$|^(active|enabled|assigned|client) services$/],
  ['package', /^(service )?(package|bundle|plan)( name)?$/],
  ['service', /^(service|product|item|engagement)( name| description| title)?$|^description$/],
  ['basis', /^(pricing|price|billing|fee|charge) (basis|type|method|model)$/],
  ['quantity', /^(quantity|qty|units?|volume|hours|no of units|number of units)$/],
  ['discount', /^(discount|disc)( %| percent| amount)?$/],
  [
    'vat',
    /^vat( rate| treatment| basis| %)?$|^tax rate$|^vat inc(l|luded|lusive)?$|^inc(l|ludes|luding|lusive)?( of)? vat$/,
  ],
  [
    'from',
    /^(start|from|effective|commencement|begin)( date| from)?$|^(fee|price|service) (start|from|effective)( date| from)?$/,
  ],
  ['to', /^(end|to|until|finish|expiry)( date)?$|^(fee|price|service) end( date)?$/],
  [
    'collected',
    /^(total |amount )?(paid|collected|received|payments?|cash received)( to date| in period)?$/,
  ],
  [
    'invoiced',
    /^(total |amount )?(invoiced|billed|revenue|sales)( to date| in period| total)?$|^invoice (amount|total|value)$/,
  ],
  ['first-name', /^(first|given|fore) ?names?$/],
  ['last-name', /^(last|family|sur) ?name$/],
  [
    'client-name',
    /^(client|customer|contact|company|business|organisation|organization|account|legal|registered|full)( full)? name$|^(client|customer|company|business|organisation|organization)$|^name$/,
  ],
];

const PERIOD: [RegExp, Charged][] = [
  [/\b(hourly|per (hour|hr))\b/, 'hour'],
  [/\b(daily|per day)\b/, 'day'],
  [/\b(unit|per (unit|employee|payslip|item))\b/, 'unit'],
  [/\b(annual(ly)?|year(ly)?|yr|per annum|p a|pa)\b/, 'annual'],
  [/\b(quarter(ly)?|qtr|pq)\b/, 'quarterly'],
  [/\b(month(ly)?|mth|pcm|p m|pm)\b/, 'monthly'],
  [/\b(week(ly)?|wk|pw)\b/, 'weekly'],
  [/\b(one off|once|setup|set up|joining)\b/, 'one-off'],
];
const everyIn = (h: string) => PERIOD.find(([r]) => r.test(h))?.[1] ?? null;
/**
 * How often a fee column is charged, by its heading. A period in the name of a service says when the
 * work is done: annual accounts are often paid for by the month. A one-off is one either way, and
 * "Monthly payroll fee" is charged by the month whichever of them is meant.
 */
const chargedIn = (h: string, prefix: string): Charged | null => {
  const beside = everyIn(h.slice(prefix.length));
  if (beside) return beside;
  const before = everyIn(prefix);
  if (before !== 'one-off' && /\bmonthly\b/.test(prefix)) return 'monthly';
  return before === 'one-off' || notAService(prefix) ? before : null;
};

/** Longer than any heading, so that a cell of running text is not worked through. */
const LONGEST = 200;

/**
 * Whether the whole of `text` is made of such pieces, one after another. Each place in it is looked
 * at once, so that no heading takes long, however it repeats itself.
 */
function madeOf(piece: RegExp, text: string): boolean {
  if (text.length > LONGEST) return false;
  const reached = new Set([0]);
  for (let from = 0; from < text.length; from++)
    if (reached.has(from))
      for (let to = from + 1; to <= text.length; to++)
        if (!reached.has(to) && piece.test(text.slice(from, to))) reached.add(to);
  return reached.has(text.length);
}

/** "Payroll fee", "Payroll annual fee" and "Payroll fee period" are all about payroll. */
const MONEY =
  /\s*\b(?:(?:annual|yearly|quarterly|monthly|weekly|hourly|daily|unit|one off|agreed|current|selected|total|net|fixed|recurring)\s+)*(?:fees?|price|charges?|amount|cost|rate|retainer|£)/y;
/** What can follow it, as in "fee per month", "fee ex vat" and "fee from apr 2025". */
const AFTER_MONEY =
  /^(?:\s*(per|a|p)\s*\w+| (ex|excl?|excluding|plus|before|without|net of|inc|incl|including)( of)?( vat)?|( (from|as of|at))?( (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)?( fy)? 20\d\d( \d{2,4})?|( fy)? \d\d \d\d| amount| £| pcm| gbp| net| per calendar month| monthly| annual(ly)?| yearly| quarterly| weekly| hourly| daily)$/;
const HOW_OFTEN =
  /^(.*?)\s*\b((fee|billing|charge|price|payment|invoice|service)\s+)?(period|frequency|interval|billing cycle|recurrence)$/;
/** Words before "fee" that do not name a service. "2025/26" and "Revised" say which fee it is. */
const NOT_A_SERVICE =
  /^(?:20\d\d|\d\d|fy ?\d+|fy|tax year|from|original|revised|actual|final|base|basic|list|renewal|renewed|starting|the|our|client|clients|service|services|customer|account|accounting|practice|total|grand total|all|annual|yearly|quarterly|monthly|weekly|hourly|daily|per (month|year|annum|quarter|week)|agreed|retainer|dd|direct debit|standing order|current|selected|net|gross|recurring|fixed|unit|billing|effective|future|override|overridden|standard|new|£|estimated|expected|invoice|payment)\s*$/;

/** What stands before the word for money in a heading. Null for a heading that is not of a fee. */
function beforeMoney(h: string): string | null {
  for (let at = 0; at < Math.min(h.length, LONGEST); at++) {
    MONEY.lastIndex = at;
    if (MONEY.test(h) && madeOf(AFTER_MONEY, h.slice(MONEY.lastIndex))) return h.slice(0, at);
  }
  return null;
}

const notAService = (words: string) => words !== '' && madeOf(NOT_A_SERVICE, words);

/** An amount that is not what the client pays now: an earlier or a suggested fee, or a cost. */
const NOT_THE_FEE =
  /\b(vat rate|tax rate|(vat|tax) amount|invoiced?|billed|paid|unpaid|received|revenue|budget|balance|outstanding|overdue|wip|turnover|labour|discount|(staff|salary|wages?|expenses?) (cost|amount)|previous|prev|prior|former|proposed|proposal|quoted?|draft|minimum|maximum|average|target|last (year|month)s?)\b|^(old|last|next|min|max)\b/;
/** One of several general fees that is a sum of the rest, or is not the one charged now. */
const BESIDE = /\b(total|estimated|future|standard|gross)\b/;
/** Beside fees for services, one that is charged as well as them, and so is a service of its own. */
const ITS_OWN = /\b(base|basic|core|accounting)\b/;
/** Columns called this say how often staff are paid or a return is due, unless they name a fee. */
const OFTEN_THE_WORK = /\b(payroll|paye|wages|vat)\b/i;

const serviceIn = (prefix: string | undefined, header: string): string | null => {
  const p = (prefix ?? '').trim();
  if (!p || notAService(p)) return null;
  // As it is written in the heading, with its capitals and punctuation.
  const words = p.split(' ').length;
  const found = new RegExp(`^\\W*((?:[A-Za-z0-9£%]+\\W+){${words - 1}}[A-Za-z0-9£%]+)`).exec(
    header,
  );
  const name = (found?.[1] ?? prefix ?? '')
    // "Payroll 2025" and "New payroll" are payroll, in another year or at another price.
    .replace(
      /^((FY\s*)?(20\d\d(\s*[/-]\s*\d{2,4})?|\d\d\s*[/-]\s*\d\d)\s+|(monthly|new|revised|original|renewal)\s+)+/i,
      '',
    )
    .replace(/(\s+(FY\s*)?(20\d\d(\s*[/-]\s*\d{2,4})?|\d\d\s*[/-]\s*\d\d))+$/i, '');
  const said = name.trim().slice(0, 60);
  return said ? `${said[0]?.toUpperCase()}${said.slice(1)}` : null;
};

const share = (values: string[], of: (v: string) => boolean) =>
  values.length === 0 ? 0 : values.filter(of).length / values.length;

/** Written where there is nothing to enter, or nothing yet. It says nothing about the column. */
export const nothingIn = (v: string) =>
  /^([-–—?.]+|[£$€]\s*[-–—]+|n\/?a|none|nil|not applicable|tbc|tba|poa|ongoing|open|current|present|to date)?$/i.test(
    v.trim(),
  );

/** An amount, in pounds or not. One that is not is read as a price Mirror cannot use. */
const isAmount = (v: string) => parseMoney(v) !== null || (/\d/.test(v) && otherMoney(v) !== null);

const valuesIn = (sheet: Sheet, column: number) =>
  sheet.rows
    .slice(0, 200)
    .map((r) => r[column] ?? '')
    .filter((v) => !nothingIn(v));

/** Headings that say when or how something is paid, and not that it is a fee. */
const PAID_BY =
  /^((monthly|annual|yearly|quarterly|weekly|per (month|year|annum|quarter|week)|pcm|pm|mrr|arr|total|direct debit|dd|standing order)\s*)+$/;

/** Whether a heading is one for a price, whichever price it is. */
export const forPrice = (header: string) => beforeMoney(key(header)) !== null;

/** A price that is not used, and not one that by its heading was only quoted, billed or paid. */
export const otherPrice = (header: string) => forPrice(header) && !NOT_THE_FEE.test(key(header));

/**
 * Columns left out that a person might miss: those with a heading for a fee or a date whose values
 * could not be read, and those that look like money. Nothing that may be a fee is dropped unseen.
 */
export function leftOut(
  sheet: Sheet,
  roles: readonly Role[],
): Map<number, 'unread' | 'maybe-a-fee' | 'other-money'> {
  const out = new Map<number, 'unread' | 'maybe-a-fee' | 'other-money'>();
  const kept = roles.flatMap((r) => (r.is === 'fee' ? [r.service] : []));
  sheet.header.forEach((header, i) => {
    const h = key(header);
    const values = roles[i]?.is === 'skip' ? valuesIn(sheet, i) : [];
    if (values.length === 0) return;
    const money = share(values, isAmount) >= 0.6;
    if (money && inOtherMoney(header, values)) {
      out.set(i, 'other-money');
      return;
    }
    if (NOT_THE_FEE.test(h)) return;
    // Headed in pounds and in other money, so what its numbers are is for the person to say.
    if (money && headedIn(header) !== null) {
      out.set(i, 'maybe-a-fee');
      return;
    }
    const day = HEADINGS.some(([is, r]) => (is === 'to' || is === 'from') && r.test(h));
    if (
      (beforeMoney(h) !== null && !money) ||
      (day && share(values, (v) => parseDay(v) !== null) < 0.6 && !money)
    ) {
      out.set(i, 'unread');
      return;
    }
    // A sum of the fees used, or another figure for one of them.
    const service = beforeMoney(h) !== null ? serviceOfHeading(header) : null;
    const another = /\bnew\b|\b20\d\d\b|\b\d\d \d\d\b/.test(h);
    if (service !== null && kept.includes(service) && !another) return;
    if (kept.length > 0 && /\b(total|gross)\b/.test(h)) return;
    const priced = share(values, (v) => /[£$€]|\d\.\d\d$/.test(v)) >= 0.6;
    if (
      money &&
      (beforeMoney(h) !== null || PAID_BY.test(h) || priced || guessService(header) !== null)
    )
      out.set(i, 'maybe-a-fee');
  });
  return out;
}

/**
 * Whether a column is of money that is not pounds, by its heading. One whose cells have their own
 * pound signs, or whose heading names pounds as well, is read cell by cell.
 */
const inOtherMoney = (header: string, values: readonly string[]) =>
  headedIn(header) !== null && !inPounds(header) && !values.some(inPounds);

/** Works out what each column is. Anything doubtful is left out, for the person to set. */
export function guessRoles(sheet: Sheet): Role[] {
  const values = sheet.header.map((_, i) => valuesIn(sheet, i));
  const heads = sheet.header.map(key);
  const roles: Role[] = heads.map(() => SKIP);

  // A column headed in dollars or euros is left for the person, who may have the same in pounds.
  const isMoney = (i: number) =>
    !inOtherMoney(sheet.header[i] ?? '', values[i] ?? []) &&
    share(values[i] ?? [], isAmount) >= 0.6;
  heads.forEach((h, i) => {
    // "Invoice frequency" is how often the fee is charged, and no amount that was invoiced.
    const often = NOT_THE_FEE.test(h.replace(/\binvoice\b/, '')) ? null : HOW_OFTEN.exec(h);
    if (often) roles[i] = { is: 'frequency', service: serviceIn(often[1], sheet.header[i] ?? '') };
    else {
      const money = NOT_THE_FEE.test(h) ? null : beforeMoney(h);
      // A column with nothing in it yet is still a fee column, as in a blank template.
      if (money !== null && (isMoney(i) || values[i]?.length === 0))
        roles[i] = {
          is: 'fee',
          service: serviceIn(money, sheet.header[i] ?? ''),
          every: chargedIn(h, money),
        };
    }
  });

  // "Payroll frequency" by itself is how often staff are paid.
  const often = roles.flatMap((r, i) =>
    r.is === 'frequency' &&
    r.service !== null &&
    !/\b(fee|billing|charge|price|payment|invoice)\b/.test(heads[i] ?? '')
      ? [{ i, service: r.service }]
      : [],
  );
  if (often.every(({ service }) => OFTEN_THE_WORK.test(service)))
    for (const { i } of often) roles[i] = SKIP;

  for (const [is, heading] of HEADINGS) {
    const at = heads.findIndex((h, i) => roles[i]?.is === 'skip' && heading.test(h));
    if (at < 0) continue;
    const seen = values[at] ?? [];
    const numbers = share(seen, (v) => companyNumber(v) !== null);
    if (is === 'company' && seen.length > 0 && numbers < 0.5) continue;
    if ((is === 'from' || is === 'to') && share(seen, (v) => parseDay(v) !== null) < 0.6) continue;
    if ((is === 'invoiced' || is === 'collected') && !isMoney(at)) continue;
    if (is === 'client-name' && seen.length > 0 && share(seen, (v) => /\p{L}/u.test(v)) < 0.5)
      continue;
    roles[at] = { is };
  }
  // Mirror's own sheets give a client as "Client 007", which is a reference and not its name.
  const named = roles.findIndex((r) => r.is === 'client-name');
  if (named >= 0 && share(values[named] ?? [], (v) => MIRROR_REF.test(v)) > 0.5) {
    roles[named] = roles.some((r) => r.is === 'client-id') ? SKIP : { is: 'client-id' };
    const other = heads.findIndex((h, i) => i !== named && roles[i]?.is === 'skip' && h === 'name');
    if (other >= 0) roles[other] = { is: 'client-name' };
  }
  const has = (is: Role['is']) => roles.some((r) => r.is === is);
  // With a service on each line, "Status" is that service's: a client can have one that has ended.
  if (has('service') && !has('service-status'))
    roles.forEach((r, i) => {
      if (r.is === 'client-status' && /^(status|state)$/.test(heads[i] ?? ''))
        roles[i] = { is: 'service-status' };
    });
  if (has('client-name'))
    roles.forEach((r, i) => {
      if (r.is === 'first-name' || r.is === 'last-name') roles[i] = SKIP;
    });

  if (!has('service') && roles.some((r) => r.is === 'fee' && r.service && r.every !== 'one-off'))
    roles.forEach((r, i) => {
      const own = ITS_OWN.exec(heads[i] ?? '')?.[1];
      if (own && (r.is === 'fee' || r.is === 'frequency') && r.service === null)
        roles[i] = { ...r, service: `${own[0]?.toUpperCase()}${own.slice(1)}` };
    });

  // One fee for each service: when a service has a fee with its own period and a yearly figure
  // worked out from it, only the first is charged. A setup or other one-off fee is beside both.
  const fees = roles.flatMap((r, i) => (r.is === 'fee' ? [{ r, i }] : []));
  const forOne = fees.filter(({ r }) => r.service !== null && r.every !== 'one-off');
  const paired = new Set(roles.flatMap((r) => (r.is === 'frequency' ? [r.service] : [])));
  for (const service of new Set(forOne.map(({ r }) => r.service))) {
    const own = forOne.filter(({ r }) => r.service === service);
    const keep =
      (paired.has(service) && own.find(({ r }) => r.every === null)) ||
      own.find(({ r }) => r.every === 'monthly') ||
      own[0];
    // Two that are charged alike are not one fee said twice. The person says which is used.
    for (const f of own) if (f !== keep && f.r.every !== keep?.r.every) roles[f.i] = SKIP;
  }
  // With services down the rows, "Amount" and "Price" are for the row's service.
  const whole = fees.filter(({ r }) => r.service === null && r.every !== 'one-off');
  if (whole.length > 1 || forOne.length > 0) {
    // A total is a sum of the rest. Monthly and yearly figures may be one fee or two, and a fee
    // beside those for each service may be their sum, which reading the rows settles.
    for (const { i } of whole) if (BESIDE.test(heads[i] ?? '')) roles[i] = SKIP;
    const left = whole.filter(({ i }) => roles[i]?.is === 'fee');
    if (left.length === 0 && forOne.length === 0 && whole[0]) roles[whole[0].i] = whole[0].r;
  }
  return roles;
}

/** What stops a sheet being read, or null when it can be. */
export type MappingFault =
  | { why: 'no-client' }
  | { why: 'twice'; is: PlainRole }
  /** A fee column with nothing to say how often it is charged. */
  | { why: 'how-often'; column: number }
  /** Columns that give the same thing for the same service, so that one cannot be told from another. */
  | { why: 'alike'; is: 'fee' | 'frequency'; columns: number[] };

export function mappingFaults(roles: readonly Role[]): MappingFault[] {
  const out: MappingFault[] = [];
  const has = (is: Role['is']) => roles.some((r) => r.is === is);
  if (!['client-name', 'last-name', 'client-id', 'company'].some((is) => has(is as PlainRole)))
    out.push({ why: 'no-client' });
  for (const is of PLAIN_ROLES)
    if (roles.filter((r) => r.is === is).length > 1) out.push({ why: 'twice', is });
  roles.forEach((r, column) => {
    if (r.is !== 'fee' || r.every !== null) return;
    if (!roles.some((f) => f.is === 'frequency' && (f.service ?? null) === r.service))
      out.push({ why: 'how-often', column });
  });
  const alike = new Map<string, number[]>();
  roles.forEach((r, column) => {
    if (r.is !== 'frequency' && (r.is !== 'fee' || r.every === 'one-off')) return;
    const service = r.service?.trim().toLowerCase() ?? '';
    const as = `${r.is}|${r.is === 'fee' ? r.every : ''}|${service}`;
    alike.set(as, [...(alike.get(as) ?? []), column]);
  });
  for (const [as, columns] of alike)
    if (columns.length > 1)
      out.push({ why: 'alike', is: as.startsWith('fee') ? 'fee' : 'frequency', columns });
  return out;
}

/** The service a heading names when its column is set to a fee by hand. Null for one like "Amount". */
export function serviceOfHeading(header: string): string | null {
  const h = key(header);
  return serviceIn(beforeMoney(h) ?? HOW_OFTEN.exec(h)?.[1] ?? h, header);
}

// ---- Mappings kept for next time ----

/** What the person confirmed for a sheet with these headings. No value from the sheet is in it. */
export interface SavedMapping {
  header: string[];
  roles: Role[];
}

/** Headings can repeat, so each is known by its words, its money and which one of them it is. */
const names = (header: readonly string[]) => {
  const seen = new Map<string, number>();
  return header.map((h) => {
    const k = `${key(h)}${headedIn(h)?.toLowerCase() ?? ''}`;
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return `${k}#${n}`;
  });
};

/** The roles confirmed before for a sheet whose headings are the same, in any order, or null. */
export function savedRoles(sheet: Sheet, saved: readonly SavedMapping[]): Role[] | null {
  const now = names(sheet.header);
  for (const s of [...saved].reverse()) {
    const then = names(s.header);
    if (then.length !== now.length || !now.every((n) => then.includes(n))) continue;
    return now.map((n) => s.roles[then.indexOf(n)] ?? SKIP);
  }
  return null;
}

const KEPT = 20;
export function withMapping(
  saved: readonly SavedMapping[],
  sheet: Sheet,
  roles: Role[],
): SavedMapping[] {
  const same = names(sheet.header).sort().join('|');
  const others = saved.filter((s) => names(s.header).sort().join('|') !== same);
  return [...others, { header: sheet.header, roles }].slice(-KEPT);
}
