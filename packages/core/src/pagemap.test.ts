import { describe, expect, it } from 'vitest';
import {
  matchPageMap,
  type PageMap,
  type ShapeNode,
  shapeSignature,
  shapeSimilarity,
  shapeTokens,
} from './pagemap.ts';

/** A minimal stand-in for a DOM element. `read` records which attributes were asked for. */
function el(
  tag: string,
  attrs: Record<string, string> = {},
  children: ShapeNode[] = [],
  read: string[] = [],
): ShapeNode {
  return {
    tagName: tag.toUpperCase(),
    getAttribute: (name) => {
      read.push(name);
      return attrs[name] ?? null;
    },
    children,
  };
}

const rows = (n: number) =>
  Array.from({ length: n }, (_, k) =>
    el('tr', { class: `row row-${k}`, 'data-id': `INV-${k}` }, [
      el('td'),
      el('td', { class: 'amount' }),
    ]),
  );

const ledger = (n: number) =>
  el('body', {}, [
    el('header', { role: 'banner', class: 'top-bar' }, [el('nav', { class: 'menu' })]),
    el('main', { role: 'main' }, [
      el('h1', { class: 'page-title' }),
      el('table', { class: 'grid' }, [el('tbody', {}, rows(n))]),
    ]),
  ]);

const form = () =>
  el('body', {}, [
    el('header', { role: 'banner', class: 'top-bar' }, [el('nav', { class: 'menu' })]),
    el('main', { role: 'main' }, [
      el('form', { class: 'editor' }, [
        el('label'),
        el('input', { class: 'field' }),
        el('select', { class: 'field' }),
        el('textarea', { class: 'notes' }),
        el('button', { class: 'primary' }),
      ]),
      el('aside', { class: 'help-panel' }, [el('p'), el('ul', {}, [el('li'), el('li')])]),
    ]),
  ]);

describe('shapeTokens', () => {
  it('reads only element types, roles and class names', () => {
    const read: string[] = [];
    const page = el('div', { class: 'grid', 'data-id': 'secret', title: 'Client Ltd' }, [], read);
    shapeTokens(page);
    expect(new Set(read)).toEqual(new Set(['role', 'class']));
  });

  it('leaves out class names that carry numbers or look generated', () => {
    const tokens = shapeTokens(
      el('div', { class: 'row row-12 x9f8a7b6c css-1q2w3e grid' }, [el('span')]),
    );
    expect(tokens.join(' ')).not.toMatch(/\d/);
    expect(tokens).toContain('>div.grid.row');
  });

  it('skips scripts and drawing elements', () => {
    const tokens = shapeTokens(
      el('main', {}, [el('script'), el('svg', {}, [el('path')]), el('p')]),
    );
    expect(tokens).toEqual(['>main', 'main>p']);
  });

  it('stops after a bounded number of elements', () => {
    const wide = el(
      'div',
      {},
      Array.from({ length: 10_000 }, (_, k) => el(`x${k % 26 ? 'a' : 'b'}`)),
    );
    expect(() => shapeTokens(wide)).not.toThrow();
  });
});

describe('page signatures', () => {
  it('match pages built the same way whatever their contents', () => {
    const a = shapeSignature(shapeTokens(ledger(3)));
    const b = shapeSignature(shapeTokens(ledger(40)));
    expect(a).toHaveLength(64);
    expect(shapeSimilarity(a, b)).toBe(1);
  });

  it('tell different layouts apart', () => {
    const a = shapeSignature(shapeTokens(ledger(10)));
    const b = shapeSignature(shapeTokens(form()));
    expect(shapeSimilarity(a, b)).toBeLessThan(0.5);
  });

  it('are deterministic', () => {
    expect(shapeSignature(['a>b', 'b>c'])).toEqual(shapeSignature(['b>c', 'a>b']));
  });
});

describe('matchPageMap', () => {
  const maps: PageMap[] = [
    {
      provider: 'quickbooks',
      workflow: 'sales',
      signature: shapeSignature(shapeTokens(ledger(5))),
    },
    {
      provider: 'quickbooks',
      workflow: 'settings',
      signature: shapeSignature(shapeTokens(form())),
    },
    { provider: 'xero', workflow: 'tax', signature: shapeSignature(shapeTokens(ledger(5))) },
  ];

  it('returns the task of the most alike page in the same application', () => {
    expect(matchPageMap(shapeSignature(shapeTokens(ledger(30))), 'quickbooks', maps)).toBe('sales');
    expect(matchPageMap(shapeSignature(shapeTokens(form())), 'quickbooks', maps)).toBe('settings');
    expect(matchPageMap(shapeSignature(shapeTokens(ledger(30))), 'xero', maps)).toBe('tax');
  });

  it('returns null when no known page is alike enough', () => {
    const odd = shapeSignature(
      shapeTokens(el('body', {}, [el('video'), el('article', { class: 'story' })])),
    );
    expect(matchPageMap(odd, 'quickbooks', maps)).toBeNull();
    expect(matchPageMap(shapeSignature(shapeTokens(form())), 'sage', maps)).toBeNull();
  });
});
