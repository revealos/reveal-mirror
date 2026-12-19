import { describe, expect, it } from 'vitest';
import { type LabelledPage, pickClient, trainBaseline } from './baseline.ts';
import { type ExtractNode, extractFeatures } from './extract.ts';
import { routeTemplate, uiLabel } from './features.ts';

/** A made-up page element. Text of a container is the text of its children, as in the DOM. */
function n(
  tag: string,
  attrs: Record<string, string> = {},
  children: (ExtractNode | string)[] = [],
): ExtractNode {
  const kids = children.filter((c): c is ExtractNode => typeof c !== 'string');
  const own = children.filter((c): c is string => typeof c === 'string').join(' ');
  return {
    tagName: tag.toUpperCase(),
    getAttribute: (name) => attrs[name] ?? null,
    children: kids,
    get textContent() {
      return [own, ...kids.map((k) => k.textContent ?? '')].filter(Boolean).join(' ');
    },
  };
}

const chrome = (org: string, section: string) =>
  n('header', {}, [
    n('button', { 'aria-haspopup': 'menu' }, [org]),
    n('nav', {}, [
      n('a', {}, ['Dashboard']),
      n('a', { 'aria-current': 'page' }, [section]),
      n('a', {}, ['Contacts']),
    ]),
  ]);

const rows = (k: number) =>
  n(
    'table',
    {},
    Array.from({ length: k }, (_, i) =>
      n('tr', {}, [n('td', {}, [`Payee ${i} Ltd`]), n('td', {}, [`£${i}12.50`])]),
    ),
  );

const pages = {
  bank: (org: string) =>
    n('body', {}, [
      chrome(org, 'Banking'),
      n('main', {}, [
        n('h1', {}, ['Reconcile']),
        n('button', {}, ['Find & match']),
        n('button', {}, ['Create']),
        n('button', {}, ['OK']),
        rows(5),
      ]),
    ]),
  sales: (org: string) =>
    n('body', {}, [
      chrome(org, 'Sales'),
      n('main', {}, [
        n('h1', {}, ['Invoices']),
        n('button', {}, ['New invoice']),
        n('a', { role: 'tab' }, ['Draft']),
        n('a', { role: 'tab' }, ['Awaiting payment']),
        rows(8),
      ]),
    ]),
  tax: (org: string) =>
    n('body', {}, [
      chrome(org, 'Tax'),
      n('main', {}, [
        n('h1', {}, ['VAT returns']),
        n('button', {}, ['Submit return']),
        n('a', { role: 'tab' }, ['Open returns']),
      ]),
    ]),
};

const ORGS = ['Northwind Traders Ltd', 'Bluebell Bakery Limited', 'Kite & Co'];
const page = (kind: keyof typeof pages, org: string, path = '/app/home') =>
  extractFeatures('acme', 'books.acme.test', path, pages[kind](org));

describe('uiLabel', () => {
  it('keeps short interface wording', () => {
    expect(uiLabel('  Find &  match ')).toBe('find & match');
  });
  it('drops anything that could carry client data', () => {
    for (const text of [
      'Invoice 1042',
      '£1,200.00',
      'ann@example.com',
      'Northwind Traders Ltd',
      'Demo Company (UK)',
      'Kite & Co',
      'see www.example.com',
      'a label that is far too long to be a button',
    ]) {
      expect(uiLabel(text), text).toBeNull();
    }
  });
});

describe('routeTemplate', () => {
  it('replaces organisation codes and identifiers, and drops queries', () => {
    expect(routeTemplate('/app/!B3MF!/bank-rec/8f3a9c1e-55aa?accountId=12')).toBe(
      '/app/{org}/bank-rec/{id}',
    );
    expect(routeTemplate('/AccountsReceivable/Edit.aspx')).toBe('/accountsreceivable/edit.aspx');
    expect(routeTemplate('/invoices/INV-0042')).toBe('/invoices/{id}');
  });
});

describe('extractFeatures', () => {
  it('never keeps names, amounts or form values', () => {
    const body = n('body', {}, [
      pages.bank('Northwind Traders Ltd'),
      n('input', { value: 'Bluebell Bakery Limited' }, ['Bluebell Bakery Limited']),
      n('textarea', {}, ['Call Annabel on 07700 900123']),
    ]);
    const features = extractFeatures('acme', 'books.acme.test', '/bank/!X1!/9f8e7d6c', body);
    const all = JSON.stringify(features).toLowerCase();
    for (const secret of [
      'northwind',
      'bluebell',
      'payee',
      '£',
      '07700',
      '12.50',
      'x1',
      'annabel',
    ]) {
      expect(all, secret).not.toContain(secret);
    }
  });

  it('keeps the application wording and which section is selected', () => {
    const f = page('bank', ORGS[0] as string);
    expect(f.landmarks).toEqual(
      expect.arrayContaining([
        'h:reconcile',
        'button:find & match',
        'sel:banking',
        'nav:dashboard',
      ]),
    );
  });

  it('describes the organisation switcher by shape only', () => {
    const f = page('bank', ORGS[0] as string);
    const switcher = f.candidates.find((c) => c.popup);
    expect(switcher).toMatchObject({ region: 'banner', orgLike: true, role: 'button' });
    expect(pickClient(f.candidates).id).toBe(switcher?.id);
  });

  it('skips hidden elements', () => {
    const f = extractFeatures(
      'acme',
      'books.acme.test',
      '/',
      n('body', {}, [n('main', { 'aria-hidden': 'true' }, [n('h1', {}, ['Secret heading'])])]),
    );
    expect(f.landmarks).toEqual([]);
  });
});

describe('pickClient', () => {
  it('leaves the client unknown when nothing looks like one', () => {
    const f = extractFeatures(
      'acme',
      'books.acme.test',
      '/',
      n('body', {}, [n('main', {}, [n('h1', {}, ['Settings']), n('button', {}, ['Save'])])]),
    );
    expect(pickClient(f.candidates).id).toBeNull();
  });
});

describe('trainBaseline', () => {
  const training: LabelledPage[] = ['bank', 'sales', 'tax'].flatMap((kind) =>
    ORGS.slice(0, 2).map((org) => ({
      features: page(kind as keyof typeof pages, org),
      task: ({ bank: 'bank_reconciliation', sales: 'sales', tax: 'tax' } as const)[
        kind as 'bank' | 'sales' | 'tax'
      ],
      group: org,
    })),
  );
  const predictor = trainBaseline(training, { useRules: false });

  it('recognises the task for an organisation it never saw', () => {
    expect(predictor.predict(page('bank', ORGS[2] as string)).task).toBe('bank_reconciliation');
    expect(predictor.predict(page('sales', ORGS[2] as string)).task).toBe('sales');
    expect(predictor.predict(page('tax', ORGS[2] as string)).task).toBe('tax');
  });

  it('answers unknown rather than guess on an unfamiliar page', () => {
    const odd = extractFeatures(
      'acme',
      'books.acme.test',
      '/help',
      n('body', {}, [
        n('main', {}, [n('h1', {}, ['Keyboard shortcuts']), n('button', {}, ['Close'])]),
      ]),
    );
    expect(predictor.predict(odd).task).toBe('unknown');
  });

  it('uses Mirror’s address rules first where it has them', () => {
    const xero = extractFeatures('xero', 'go.xero.com', '/app/!B3MF!/vatuk/list', n('body'));
    const p = trainBaseline([]).predict(xero);
    expect(p).toMatchObject({ task: 'tax', taskConfidence: 1 });
    expect(p.evidence).toContain('route_rule');
  });
});
