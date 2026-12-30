import {
  A_YEAR,
  agreedValue,
  changeMonths,
  companyNumber,
  type Discount,
  type Frequency,
  legalForm,
  type MonthKey,
  nameKey,
  type PriceBasis,
  sameForm,
  serviceName,
  type Term,
  type TermState,
} from '@mirror/core';
import {
  type Charged,
  forPrice,
  type MappedSheet,
  nothingIn,
  otherPrice,
  type PlainRole,
  serviceOfHeading,
} from './columns.ts';
import type { ClientState, Doubt, Found, FoundClient, Issue, SourceId } from './found.ts';
import {
  headedIn,
  inPounds,
  otherMoney,
  parseDay,
  parseMoney,
  parsePrice,
  readCharged,
} from './sheet.ts';

export interface ReadOptions {
  source: SourceId;
  /** Whether the prices have VAT in them. `unknown` uses them as they are written. */
  vat: 'exclusive' | 'inclusive' | 'unknown';
  /** A fee of nothing is a real fee. Many exports write 0 where none was entered. */
  zeroIsFee: boolean;
  /** The month the fees are for: this one, unless a test says otherwise. */
  month?: MonthKey;
}

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const readClientState = (text: string): ClientState => {
  const w = words(text);
  if (/\b(prospect|lead|proposal|proposed|enquiry|lost)\b/.test(w)) return 'prospect';
  if (
    /\b(archived?|inactive|(not|non) active|ended|cancell?ed|withdrawn|former|ceased|closed|left|leaver|disengaged|dormant client|no longer|lost|terminated|resigned|deleted)\b/.test(
      w,
    )
  )
    return 'archived';
  return 'active';
};

/** What a line's status says of its client, when it is a word for a client and not for a service. */
const readLineState = (text: string): ClientState | null => {
  const w = words(text);
  if (/\b(prospect|lead|enquiry)\b/.test(w)) return 'prospect';
  return /\b(archived?|inactive|former|left|leaver|disengaged)\b/.test(w) ? 'archived' : null;
};

/**
 * Null when it is not a state Mirror knows, which the person is told. Under a plain "Status", "Not
 * started" and "Awaiting records" can be about the work, and say nothing of whether it is charged.
 */
const readTermState = (text: string, plain: boolean): TermState | null => {
  const w = words(text);
  if (!plain && /\b(draft|sent|pending|awaiting|not (yet )?(started|sent))\b/.test(w))
    return 'proposed';
  if (
    /\b(propos\w*|quote\w*|unsent|unsigned|prospect|lead|(awaiting|pending) (signature|acceptance|approval|client approval)|not (yet )?(signed|accepted|agreed))\b/.test(
      w,
    )
  )
    return 'proposed';
  if (/\b(on hold|paused?|suspended|hold)\b/.test(w)) return 'paused';
  if (
    /\b(inactive|no longer \w+|(not|non) (active|live|current|charged|billed|required|needed|provided|engaged|in use)|ended|ceased|cancell?ed|archived?|removed|deleted|disabled|off|no|stopped|expired|terminated|lost|declined|rejected|withdrawn|closed|superseded|replaced|former|left|resigned|disengaged)\b/.test(
      w,
    )
  )
    return 'ended';
  if (/\bnot\b/.test(w)) return null;
  return /\b(active|current|live|ongoing|on|yes|enabled|agreed|accepted|signed|approved|started|running|engaged|in (progress|force)|open)\b/.test(
    w,
  )
    ? 'active'
    : null;
};

/** A discount from its cell, or null when it is not one. `share`: the heading says it is a share. */
function readDiscount(text: string, share: boolean): Discount | null {
  const words = text.trim().replace(/\s*(off|discount)$/i, '');
  const percent = /^(\d{1,3}(?:\.\d+)?)\s*(%|percent|pc)?$/i.exec(words);
  if (percent && (percent[2] || share)) {
    const n = Number(percent[1]);
    // Excel keeps 10% as 0.1.
    const off = Math.round(n * (percent[2] || n >= 1 ? 100 : 10_000));
    return off <= 10_000 ? { share: off } : null;
  }
  const pence = parseMoney(words);
  // Less than a pound is more likely a share that lost its sign.
  return pence !== null && (pence === 0 || pence >= 100) ? { pence } : null;
}

/**
 * Whether a cell says its row's prices have VAT in them. Null when it does not. "No" answers only a
 * heading that asks it, such as "VAT included": under "VAT" it may be that a client is not registered.
 */
export function vatSaid(text: string, heading = ''): 'exclusive' | 'inclusive' | null {
  const w = words(text);
  if (/^(y|yes|true|n|no|false)$/.test(w)) {
    if (!/\binc/.test(words(heading))) return null;
    return /^[yt]/.test(w) ? 'inclusive' : 'exclusive';
  }
  // With no VAT on it, there is none in it to take out.
  if (/^0+(\.0+)?\s*%?$/.test(text.trim()) || w === 'nil') return 'exclusive';
  if (/\bnot inc|\b(ex|excl\w*|excluding|plus|none|no vat|exempt|zero|outside)\b/.test(w))
    return 'exclusive';
  // "20% (VAT on Income)" is the name of a rate, and says nothing about the price.
  return /\binc(l|lusive|lude[sd]?|luding)?\b/.test(w) ? 'inclusive' : null;
}

/** The services in one cell, without anything in brackets: it says when work is done, not billed. */
export function readServiceList(text: string): string[] {
  const list = text
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .split(/[;,|\n\r]+/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => /\p{L}/u.test(s) && !/^(none|n\/a|no|yes)$/i.test(s));
  return [...new Set(list)];
}

const BASIS: Partial<Record<Charged, PriceBasis>> = { hour: 'hourly', day: 'daily', unit: 'unit' };
const basisOf = (c: Charged | null) => (c === null ? undefined : BASIS[c]);
const periodOf = (c: Charged | null) => (c === null || BASIS[c] ? undefined : (c as Frequency));
/** Ways to say that a price is one amount for the period. */
const FIXED = /^(fixed|flat|recurring|standard|agreed|set|package|retainer|value|monthly)\b/;

/** "Total", "Grand total:" or "Total monthly fees", and not a client called Total Plumbing. */
const A_TOTAL =
  /^(grand |sub ?-?)?(totals?|count|average|sum)\b([\s:.£%&()-]|\d|\b(fees?|amounts?|value|monthly|annual(ly)?|yearly|quarterly|recurring|income|revenue|active|clients?|services?|per|month|year|gbp|net|gross|vat|ex|exc|excl|inc|incl|all|billing|billed|invoiced|mrr|arr)\b)*$|^totals? (for|of)\b/i;

/** A row's fee, before it is known which others it belongs with. */
interface RowFee {
  /** Nothing is entered for this service, so the client is taken not to have it. */
  none: boolean;
  service: string | null;
  term: Omit<Term, 'id'>;
  doubts: Doubt[];
  zero: boolean;
  /** One fee for the client, repeated on the line of each of its services. */
  forAll?: boolean;
}

interface Row {
  where: string;
  /** Which sheet it is in, counting from 0. */
  sheet: number;
  id: string | null;
  company: string | null;
  name: string;
  tradingAs: string | null;
  type: string | null;
  state: ClientState | null;
  /** What a plain "Status" beside a service says of the client. Undefined when there is none. */
  line: ClientState | null | undefined;
  services: string[];
  fees: RowFee[];
  invoiced: number | null;
  collected: number | null;
  /** The sheet has a line for each service, so a client is expected more than once. */
  perService: boolean;
  /** The sheet says which package a service is in, so one that is in none is charged besides. */
  saysPackage: boolean;
}

function readRows(
  { sheet, roles }: MappedSheet,
  index: number,
  options: ReadOptions,
  issue: IssueLog,
): Row[] {
  const column = new Map(roles.map((r, i) => [r.is, i]));
  const fees = roles.flatMap((r, i) => (r.is === 'fee' ? [{ ...r, i }] : []));
  const periods = new Map(
    roles.flatMap((r, i) => (r.is === 'frequency' ? [[r.service, i] as const] : [])),
  );
  const perService = column.has('service');
  const shareOff = /%|percent/i.test(sheet.header[column.get('discount') ?? -1] ?? '');
  const seen = new Set<string>();
  const out: Row[] = [];
  // Excel's own subtotals are lines such as "Oak Ltd Total", below those for Oak Ltd.
  const labels = new Set(
    sheet.rows.flatMap((cells) =>
      (['client-name', 'client-id', 'service'] as const).flatMap(
        (is) => (cells[column.get(is) ?? -1] ?? '').trim().toLowerCase() || [],
      ),
    ),
  );
  const isTotal = (text: string) => {
    const of = /^(.+?) (total|count|average|sum)$/i.exec(text.trim())?.[1];
    return A_TOTAL.test(text.trim()) || (of !== undefined && labels.has(of.toLowerCase()));
  };
  const vatHeading = sheet.header[column.get('vat') ?? -1] ?? '';
  const statusOf = column.get('service-status');
  // With "Accepted" or "Signed" beside them, "Draft" and "Sent" are about a proposal.
  const proposals = sheet.rows.some((cells) =>
    /\b(accepted|signed(?! off)|declined|rejected|unsigned|awaiting (signature|acceptance))\b/i.test(
      cells[statusOf ?? -1] ?? '',
    ),
  );
  const plainStatus = /^\s*(status|state)\s*$/i.test(sheet.header[statusOf ?? -1] ?? '');
  /** Prices that are not used, which can show what the one that is used already has off it. */
  const others = roles.flatMap((r, i) =>
    r.is === 'skip' && forPrice(sheet.header[i] ?? '') ? [i] : [],
  );
  const net = fees.some((f) => /\b(net|discounted|after)\b/i.test(sheet.header[f.i] ?? ''));
  // Merged cells and grouped exports name a client once, above all of its lines. A sheet that says
  // the name again on the next line does not do that, so a line with none in it has lost it.
  const whose = (['client-name', 'last-name', 'client-id', 'company'] as const).flatMap(
    (is) => column.get(is) ?? [],
  );
  const labelOf = (cells: readonly string[]) =>
    whose
      .map((i) => (cells[i] ?? '').trim())
      .join('|')
      .replace(/^\|+$/, '');
  const grouped =
    perService &&
    !sheet.rows.some((cells, i) => {
      const label = labelOf(cells);
      return label !== '' && label === labelOf(sheet.rows[i - 1] ?? []);
    });
  let above: string[] | null = null;
  sheet.rows.forEach((written, n) => {
    let cells: readonly string[] = written;
    if (grouped && labelOf(written) === '' && above && (written[column.get('service') ?? -1] ?? ''))
      cells = written.map((c, i) => {
        const over = above?.[i] ?? '';
        if (whose.includes(i)) return over;
        // So is a word for the client, such as "Former", written once beside its name.
        return c === '' && i === statusOf && plainStatus && readLineState(over) ? over : c;
      });
    const where = `${sheet.name}, row ${sheet.lines[n]}`;
    const at = (is: PlainRole) => (cells[column.get(is) ?? -1] ?? '').trim();
    const person = [at('first-name'), at('last-name')].filter(Boolean).join(' ');
    const id = at('client-id') || null;
    const name = at('client-name') || person || at('trading');
    if (
      !at('company') &&
      (isTotal(name || id || (cells.find(Boolean) ?? '')) ||
        (id !== null && isTotal(id)) ||
        (at('service') !== '' && isTotal(at('service'))))
    ) {
      issue('total-row', where);
      above = null;
      return;
    }
    const company = companyNumber(at('company'));
    if (at('company') && !company && /\d/.test(at('company'))) issue('bad-company', where);
    if (!name && !id && !company) {
      issue('no-name', where);
      return;
    }
    above = [...cells];
    const same = JSON.stringify(cells);
    if (seen.has(same)) {
      issue('same-row', where);
      return;
    }
    seen.add(same);

    /** An amount as written, with the money its heading says it is in: 500 under "Fee ($)" is $500. */
    const priceAt = (i: number | undefined) => {
      const written = (cells[i ?? -1] ?? '').trim();
      const other = headedIn(sheet.header[i ?? -1] ?? '');
      return other && /^\d/.test(written) && !inPounds(written) ? `${other} ${written}` : written;
    };

    const day = (is: 'from' | 'to') => {
      const read = parseDay(at(is));
      if (!nothingIn(at(is)) && !read) issue('bad-day', where);
      return read;
    };
    const [from, to] = [day('from'), day('to')];
    const package_ = at('package');
    const quantityText = at('quantity').replace(/,/g, '');
    const quantity = /^\d+(\.\d+)?$/.test(quantityText) ? Number(quantityText) : null;
    const stated = readCharged(at('basis'));
    const rowVat = vatSaid(at('vat'), vatHeading);

    const state = nothingIn(at('service-status'))
      ? 'active'
      : readTermState(
          at('service-status'),
          plainStatus &&
            !(proposals && /^(draft|sent|pending|viewed|opened)$/i.test(at('service-status'))),
        );

    const read = fees.map((f): RowFee => {
      const written = priceAt(f.i);
      // Excel writes a fee of nothing as "£-".
      const text = /^([-–—]+|[£$€]\s*[-–—]+|n\/?a|none|nil)$/i.test(written) ? '' : written;
      const service = f.service ?? (at('service') || null);
      const often_ = (cells[periods.get(f.service) ?? -1] ?? '').trim();
      const oftenText = nothingIn(often_) ? '' : often_;
      const price = parsePrice(text);
      const pence = price?.pence ?? null;
      const often = readCharged(oftenText);
      const said = price?.every ?? null;
      // A heading such as "Annual fee" says more about its column than another column does.
      const elsewhere = periodOf(f.every) ?? periodOf(often) ?? periodOf(stated);
      const period = periodOf(said) ?? elsewhere;
      const basis =
        basisOf(f.every) ?? basisOf(said) ?? basisOf(often) ?? basisOf(stated) ?? 'fixed';
      const doubts: Doubt[] = [];
      if (pence === null && !nothingIn(text))
        doubts.push({
          why: /\d/.test(text) && otherMoney(text) ? 'other-money' : 'price-text',
          text: text.slice(0, 40),
        });
      if (pence) {
        if (state === null)
          doubts.push({ why: 'status-text', text: at('service-status').slice(0, 40) });
        if (oftenText && often === null && periodOf(f.every) === undefined)
          doubts.push({ why: 'frequency-text', text: oftenText.slice(0, 40) });
        if (periodOf(said) && elsewhere && periodOf(said) !== elsewhere)
          doubts.push({ why: 'two-periods', text: text.slice(0, 40) });
        if (at('basis') && stated === null && !FIXED.test(words(at('basis'))))
          doubts.push({ why: 'basis-text', text: at('basis').slice(0, 40) });
        if (basis === 'fixed' && quantity !== null && quantity !== 1)
          doubts.push({ why: 'quantity', service, quantity });
      }
      // Its amount may be in a column that is not used, which is not the same as having none.
      const amountIn = (i: number) => {
        const other = priceAt(i);
        return (parseMoney(other) ?? 0) > 0 || (otherMoney(other) !== null && /[1-9]/.test(other));
      };
      const beside =
        text === ''
          ? others.find((i) => {
              const header = sheet.header[i] ?? '';
              return (
                otherPrice(header) &&
                (serviceOfHeading(header) ?? '').toLowerCase() ===
                  (f.service ?? '').toLowerCase() &&
                amountIn(i)
              );
            })
          : undefined;
      if (beside !== undefined)
        doubts.push(
          otherMoney(priceAt(beside))
            ? { why: 'other-money', text: priceAt(beside).slice(0, 40) }
            : { why: 'other-column', text: (sheet.header[beside] ?? '').slice(0, 40) },
        );
      const vat = price?.vat ?? rowVat ?? options.vat;
      const zero = pence === 0 && !options.zeroIsFee;
      if (zero) issue('zero-fee', where);
      return {
        service,
        doubts,
        zero,
        // In a column for one service, an empty cell is a client without it, unless its period is
        // there to say that only the price is missing.
        none: f.service !== null && text === '' && oftenText === '' && beside === undefined,
        term: {
          name: service,
          service: null,
          basis,
          // Hours, days and units are taken as so many a month unless another column says.
          frequency: period ?? (basis === 'fixed' ? null : 'monthly'),
          pence: zero ? null : pence,
          quantity: basis === 'fixed' ? null : quantity,
          varies: basis === 'hourly' || basis === 'daily',
          discount: null,
          vat,
          vatShare: vat === 'inclusive' ? vatRate(at('vat'), vatHeading, pence) : null,
          pack: package_
            ? { id: serviceName(package_), name: package_, whole: !service, priced: !service }
            : null,
          from,
          to,
          dated: false,
          state: state ?? 'active',
        },
      };
    });
    /** What was invoiced or paid, which is only shown when it is in pounds. */
    const sum = (is: 'invoiced' | 'collected') => {
      const written = priceAt(column.get(is));
      if (/[1-9]/.test(written) && otherMoney(written)) issue('other-money', where);
      return parseMoney(written);
    };
    out.push({
      where,
      sheet: index,
      id,
      company,
      name: name || (id ?? company ?? ''),
      tradingAs: at('trading') || null,
      type: at('client-type') || null,
      state: at('client-status') ? readClientState(at('client-status')) : null,
      line:
        statusOf === undefined || !plainStatus ? undefined : readLineState(at('service-status')),
      services: [
        ...readServiceList(at('service-list')),
        // A line for a service with no price at all still says the client has it.
        ...(at('service') && fees.length === 0 ? [at('service')] : []),
      ],
      fees: discounted(agreeing(read), priceAt(column.get('discount')), {
        share: shareOff,
        net,
        others: others.flatMap((i) => parseMoney(priceAt(i)) ?? []),
      }),
      invoiced: sum('invoiced'),
      collected: sum('collected'),
      perService,
      saysPackage: column.has('package'),
    });
  });
  const only = fees.filter((f) => f.every !== 'one-off');
  if (perService && only.length === 1 && only[0]?.service === null)
    repeated(out, sheet.header[only[0].i] ?? '');
  return out;
}

/**
 * A list joined from two can have the client's one fee on the line of each of its services. It is
 * taken as that when the heading says so and every client's lines bear it out, and asked about when
 * only the lines do.
 */
function repeated(rows: readonly Row[], heading: string): void {
  const by = new Map<string, RowFee[]>();
  for (const r of rows)
    for (const f of r.fees)
      if (f.term.pence && f.service !== null && !f.term.pack && f.term.frequency !== 'one-off') {
        const whose = r.id ?? r.company ?? nameKey(r.name);
        by.set(whose, [...(by.get(whose) ?? []), f]);
      }
  const several = [...by.values()].filter((own) => own.length > 1);
  const alike = several.every((own) =>
    own.every(
      (f) => f.term.pence === own[0]?.term.pence && f.term.frequency === own[0]?.term.frequency,
    ),
  );
  if (several.length === 0 || !alike) return;
  // Two services at one price in one client's "Total" are as likely to be a price each.
  const many = several.length > 1 || several.some((own) => own.length > 2);
  if (/\bclient\b/i.test(heading) || (many && /\b(total|overall|combined)\b/i.test(heading))) {
    const once = new Set(several.flat());
    for (const r of rows)
      for (const f of r.fees)
        if (once.has(f)) {
          r.services.push(f.service as string);
          Object.assign(f, { service: null, forAll: true, term: { ...f.term, name: null } });
        }
  } else if (
    several.length > 2 ||
    several.some((own) => own.length > 2) ||
    /\b(total|overall|combined)\b/i.test(heading)
  )
    for (const [first] of several) first?.doubts.push({ why: 'package-price', name: null });
}

/** 20% unless the column gives another rate. It may give the amount of VAT, which is not one. */
const vatRate = (text: string, heading: string, pence: number | null) => {
  const rate = /(\d{1,2}(?:\.\d+)?)\s*%/.exec(text) ?? /^\s*(\d{0,2}(?:\.\d+)?)\s*$/.exec(text);
  const n = Number(rate?.[1] || Number.NaN);
  if (!Number.isFinite(n)) return 2_000;
  if (!/%/.test(text) && !/rate|%/i.test(heading)) {
    // £5 of VAT in £30 is not a rate of 5%.
    if (pence !== null && Math.abs(pence / 6 - n * 100) <= 2) return 2_000;
    if (![5, 20, 0.05, 0.2].includes(n)) return 2_000;
  }
  // Excel keeps 20% as 0.2.
  return Math.round(n * (/%/.test(text) || n >= 1 ? 100 : 10_000));
};

/**
 * A row can give one fee two ways, such as by the month and by the year. When they agree one is
 * kept; when they do not, the fee is not known until the person says.
 */
function agreeing(fees: RowFee[]): RowFee[] {
  const out: RowFee[] = [];
  const by = new Map<string | null, RowFee[]>();
  for (const f of fees) by.set(f.service, [...(by.get(f.service) ?? []), f]);
  for (const own of by.values()) {
    const known = own.filter((f) => f.term.pence !== null);
    // One-off and recurring charges for the same service are two things, not one said twice.
    const once = known.filter((f) => f.term.frequency === 'one-off');
    out.push(...once);
    const [first, ...against] = byWork(
      known.filter((f) => !once.includes(f)),
      out,
    );
    if (!first) {
      const rest = own.filter((f) => !once.includes(f));
      const text = rest.find((f) => f.doubts.length) ?? rest[0];
      if (text) out.push(text);
      continue;
    }
    const year = (f: RowFee) => {
      const every = f.term.frequency;
      return every && every !== 'one-off' && f.term.basis === 'fixed'
        ? (f.term.pence as number) * A_YEAR[every]
        : null;
    };
    const base = year(first);
    const agree = against.every((f) => {
      const y = year(f);
      return y !== null && base !== null && Math.abs(y - base) <= Math.max(100, base * 0.005);
    });
    // An amount in other money beside it could not be set against it, so the person is told.
    const apart = own.flatMap((f) =>
      f.term.pence === null ? f.doubts.filter((d) => d.why === 'other-money') : [],
    );
    first.doubts.push(...apart);
    if (agree) out.push(first);
    else
      out.push({
        ...first,
        term: { ...first.term, pence: null },
        doubts: [...first.doubts, { why: 'two-fees', service: first.service }],
      });
  }
  return out;
}

/**
 * A rate beside a fee. With a quantity it is what the fee was worked out from; without one it is for
 * work charged on top, which is put in `apart` and shown by itself. Gives the rest.
 */
function byWork(fees: RowFee[], apart: RowFee[]): RowFee[] {
  const [fixed] = fees.filter((f) => f.term.basis === 'fixed');
  if (!fixed) return fees;
  return fees.filter((f) => {
    const { basis, quantity, pence } = f.term;
    if (basis === 'fixed') return true;
    if (quantity === null) {
      const each = { hourly: 'hour', daily: 'day', unit: 'unit' }[basis];
      const name = `${f.service ?? 'Work'} by the ${each}`;
      apart.push({ ...f, service: name, term: { ...f.term, name } });
      return false;
    }
    if (Math.abs((pence as number) * quantity - (fixed.term.pence as number)) > 1) return true;
    fixed.doubts = fixed.doubts.filter((d) => d.why !== 'quantity');
    return false;
  });
}

/** An amount off a row is off it once. When the row has several fees, nothing says which. */
function discounted(
  fees: RowFee[],
  text: string,
  {
    share,
    net,
    others,
  }: {
    /** The heading says it is a share. */
    share: boolean;
    /** The heading of a fee says that something has been taken off it. */
    net: boolean;
    /** Prices in the row that are not used. */
    others: readonly number[];
  },
): RowFee[] {
  if (!text || /^(-|n\/?a|none|no|nil)$/i.test(text)) return fees;
  const off = readDiscount(text, share);
  if (off && 'pence' in off && off.pence === 0) return fees;
  const priced = fees.filter((f) => f.term.pence !== null && f.term.frequency !== 'one-off');
  const [one, more] = priced;
  if (off && one && !more) {
    const fee = one.term.pence as number;
    const less = (p: number) => ('share' in off ? p * (1 - off.share / 10_000) : p - off.pence);
    if (others.some((p) => p !== fee && Math.abs(less(p) - fee) <= 100)) return fees;
    if (net && !others.some((p) => Math.abs(less(fee) - p) <= 100))
      return fees.map((f) =>
        f === one
          ? { ...f, doubts: [...f.doubts, { why: 'discount-off', text: text.slice(0, 40) }] }
          : f,
      );
  }
  if (off && ('share' in off || priced.length === 1))
    return fees.map((f) => (priced.includes(f) ? { ...f, term: { ...f.term, discount: off } } : f));
  return fees.map((f) =>
    f === priced[0]
      ? { ...f, doubts: [...f.doubts, { why: 'discount-text', text: text.slice(0, 40) }] }
      : f,
  );
}

type IssueLog = (kind: Issue['kind'], where: string) => void;

function issueLog(): { log: IssueLog; all: () => Issue[] } {
  const by = new Map<Issue['kind'], Set<string>>();
  return {
    log: (kind, where) => {
      by.set(kind, (by.get(kind) ?? new Set()).add(where));
    },
    all: () => [...by].map(([kind, where]) => ({ kind, where: [...where] })),
  };
}

/**
 * Puts the rows of one or more sheets together into clients. Rows belong together by the source's
 * own identifier, then the company number, then a name that only one client has.
 */
export function readClients(sheets: readonly MappedSheet[], options: ReadOptions): Found {
  const { log, all } = issueLog();
  // Sheets with a line for each client first: they are what the others join on to.
  const read = sheets
    .map((s, i) => ({
      rows: readRows(s, i, options, log),
      perService: s.roles.some((r) => r.is === 'service'),
    }))
    .sort((a, b) => Number(a.perService) - Number(b.perService));

  const groups: Row[][] = [];
  const index = {
    id: new Map<string, Row[][]>(),
    co: new Map<string, Row[][]>(),
    name: new Map<string, Row[][]>(),
  };
  const add = (map: Map<string, Row[][]>, key: string | null, group: Row[][] | Row[]) => {
    if (!key) return;
    const list = map.get(key) ?? [];
    if (!list.includes(group as Row[])) list.push(group as Row[]);
    map.set(key, list);
  };
  const idOf = (g: Row[]) => g.find((r) => r.id)?.id ?? null;
  const companyOf = (g: Row[]) => g.find((r) => r.company)?.company ?? null;
  for (const { rows } of read) {
    // Groups from this same sheet: a second line with only a name in common may be a namesake.
    const mine = new Set<Row[]>();
    for (const row of rows) {
      const apart = (g: Row[]) =>
        (row.id && idOf(g) && idOf(g) !== row.id) ||
        (row.company && companyOf(g) && companyOf(g) !== row.company) ||
        // "Oak Ltd" and "Oak LLP" are two clients.
        g.some((r) => !sameForm(r.name, row.name));
      const named = (index.name.get(nameKey(row.name)) ?? []).filter((g) => !apart(g));
      let into: Row[] | undefined = row.id ? index.id.get(row.id)?.[0] : undefined;
      if (!into && row.company) {
        const same = (index.co.get(row.company) ?? []).filter((g) => !apart(g));
        if (same.length === 1) into = same[0];
      }
      if (!into && named.length === 1) {
        const [only] = named as [Row[]];
        if (row.perService || !mine.has(only)) into = only;
        else log('same-client', row.where);
      } else if (!into && named.length > 1) {
        // With nothing to say whose it is, a fee must not be given to either of them. In a list with
        // a line for each client, it is one more client with that name.
        const another = !row.perService && named.every((g) => mine.has(g));
        log(another ? 'same-client' : 'not-joined', row.where);
        if (!another) continue;
      }
      if (into) into.push(row);
      else {
        into = [row];
        groups.push(into);
      }
      mine.add(into);
      add(index.id, row.id, into);
      add(index.co, row.company, into);
      add(index.name, nameKey(row.name), into);
    }
  }

  const numbered = sheets.some((s) => s.roles.some((r) => r.is === 'company'));
  const month = options.month ?? new Date().toISOString().slice(0, 7);
  const used = new Map<string, number>();
  const clients = groups.map((rows): FoundClient => {
    const id = idOf(rows);
    const company = companyOf(rows);
    const first = rows[0] as Row;
    const base = id
      ? `id:${id}`
      : company
        ? `co:${company}`
        : `name:${nameKey(first.name)}|${legalForm(first.name) ?? ''}`;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return {
      key: n === 1 ? base : `${base}#${n}`,
      externalId: id,
      name: first.name,
      tradingAs: rows.find((r) => r.tradingAs)?.tradingAs ?? null,
      company,
      ...(numbered ? {} : { companyUnread: true as const }),
      type: rows.find((r) => r.type)?.type ?? null,
      state: rows.find((r) => r.state)?.state ?? stateOfLines(rows),
      ...termsOf(rows, month),
      revenue: (['invoiced', 'collected'] as const).flatMap((kind) => {
        const amounts = rows.flatMap((r) => (r[kind] === null ? [] : [r[kind]]));
        return amounts.length ? [{ kind, pence: amounts.reduce((s, p) => s + p, 0) }] : [];
      }),
    };
  });
  return {
    source: options.source,
    practice: null,
    clients,
    issues: all(),
    complete: true,
    read: { vat: options.vat, zeroIsFee: options.zeroIsFee },
  };
}

/** A client whose every line has the same word for a former client or a prospect is one. */
const stateOfLines = (rows: readonly Row[]): ClientState => {
  const said = rows.flatMap((r) => (r.line === undefined ? [] : [r.line]));
  return (said.length === rows.length && said.every((s) => s === said[0]) && said[0]) || 'active';
};

function termsOf(
  rows: readonly Row[],
  month: MonthKey,
): Pick<FoundClient, 'terms' | 'services' | 'doubts'> {
  const doubts: Doubt[] = [];
  let terms: Term[] = [];
  const from = new Map<Term, number>();
  /** Fees from a sheet that does not say what is in a package. */
  const unsaid = new Set<string>();
  const services = new Set(rows.flatMap((r) => r.services));
  for (const { sheet, fees, saysPackage } of rows)
    for (const fee of fees) {
      doubts.push(...fee.doubts);
      const { term, service } = fee;
      if (fee.none) continue;
      // An empty fee for the client as a whole says nothing. Beside a service's name, or with its
      // period, it shows that the client has the service and that its price is missing.
      if (term.pence === null && fee.doubts.length === 0 && (service === null || fee.zero))
        continue;
      const base = [serviceName(service ?? term.pack?.name ?? 'fee'), term.from ?? ''].join('|');
      const twins = terms.filter((t) => t.id === base || t.id.startsWith(`${base}#`));
      const same = twins.find(
        (t) =>
          t.pence === term.pence &&
          t.frequency === term.frequency &&
          t.quantity === term.quantity &&
          t.state === term.state,
      );
      if (same) {
        // The price of a package is often repeated on its lines. Two files can hold the same fee.
        if (term.pence !== null && !term.pack?.whole && !fee.forAll && from.get(same) === sheet)
          doubts.push({ why: 'service-repeated', service: service ?? 'The fee' });
        continue;
      }
      const made = { ...term, id: twins.length ? `${base}#${twins.length + 1}` : base };
      from.set(made, sheet);
      if (!saysPackage) unsaid.add(made.id);
      terms.push(made);
    }
  // A start date alone may be when the service began. Two prices one after the other are a change,
  // and one with no start is the price before the others.
  const lines = new Map<string, Term[]>();
  for (const t of terms)
    if (t.state === 'active' && t.frequency !== 'one-off' && t.pence !== null) {
      const line = `${t.pack?.whole ? 'pack' : 'service'}|${serviceName(t.name ?? t.pack?.name ?? '')}`;
      lines.set(line, [...(lines.get(line) ?? []), t]);
    }
  for (const line of lines.values()) {
    if (line.length < 2) continue;
    line.sort((a, b) => (a.from ?? '').localeCompare(b.from ?? ''));
    const [first] = line as [Term];
    const clash = line.some((t, i) => {
      const next = line[i + 1];
      if (!next || (t.to !== null && next.from !== null && t.to < next.from)) return false;
      // Both are in force at once. Only a new price for the same thing takes the other's place.
      return t.from === next.from || t.frequency !== next.frequency || t.basis !== next.basis;
    });
    for (const t of line) t.dated = true;
    if (clash)
      doubts.push({ why: 'service-twice', service: first.name ?? first.pack?.name ?? 'The fee' });
  }
  // Services inside a package that has a price are not charged again.
  const priced = new Set(
    terms.flatMap((t) => (t.pack?.whole && t.pence !== null ? [t.pack.id] : [])),
  );
  for (const t of terms) if (t.pack && !t.pack.whole) t.pack.priced = priced.has(t.pack.id);
  // One price on every line of a package is more likely the package's than each service's.
  for (const id of new Set(
    terms.flatMap((t) => (t.pack && !priced.has(t.pack.id) ? t.pack.id : [])),
  )) {
    const own = terms.filter(
      (t) =>
        t.pack?.id === id && t.pence !== null && t.frequency !== 'one-off' && t.state === 'active',
    );
    const [one] = own;
    if (one && own.length > 1 && own.every((t) => t.pence === one.pence))
      doubts.push({ why: 'package-price', name: one.pack?.name ?? 'the package' });
  }

  const charged = (t: Term) => t.frequency !== 'one-off' && t.state === 'active';
  /** Fees that are for the same services as others are never added to them. */
  const settle = (own: (t: Term) => boolean, against: (t: Term) => boolean) => {
    const others = terms.filter((t) => !own(t));
    // Now, and from each later month that something changes.
    const both = changeMonths(terms, month)
      .filter((m) => m >= month)
      .flatMap((m) => {
        const whole = agreedValue(terms.filter(own), m).contracted?.monthlyPence;
        const { contracted, unknown } = agreedValue(others.filter(against), m);
        if (whole === undefined) return [];
        const sum = contracted?.monthlyPence ?? null;
        const agrees =
          sum !== null &&
          unknown.length === 0 &&
          Math.abs(sum - whole) <= Math.max(100, whole * 0.005);
        return [{ whole, sum, agrees }];
      });
    const differs = both.find((b) => b.sum !== null && !b.agrees);
    if (differs) {
      terms = terms.map((t) => (own(t) ? { ...t, pence: null } : t));
      doubts.push({ why: 'total-differs', pence: differs.whole });
    } else if (both.some((b) => b.agrees)) terms = others;
    else if (both.length > 0) {
      // Services with no price of their own are covered by it.
      const covered = others.filter(
        (t) => against(t) && t.name && t.pence === null && charged(t) && t.basis === 'fixed',
      );
      for (const t of covered) services.add(t.name as string);
      terms = terms.filter((t) => !covered.includes(t));
    }
  };
  // The price of a package in one file, and in another its services with no word of the package.
  const apart = (t: Term) => t.pack === null && t.name !== null && unsaid.has(t.id);
  if (terms.some((t) => apart(t) && charged(t)))
    settle((t) => t.pack?.whole === true && charged(t), apart);
  // A fee for the client as a whole is for its services.
  settle(
    (t) => t.name === null && !t.pack?.whole && charged(t),
    () => true,
  );
  const named = new Set(terms.flatMap((t) => (t.name ? [serviceName(t.name)] : [])));
  const seen = new Set<string>();
  return {
    terms,
    services: [...services].filter((s) => !named.has(serviceName(s))),
    doubts: doubts.filter((d) => {
      const k = JSON.stringify(d);
      return !seen.has(k) && seen.add(k);
    }),
  };
}
