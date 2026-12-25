import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSentaList, SentaError, sentaList } from '../net/senta.ts';
import type { ImportSource } from './found.ts';
import { readClients } from './read.ts';
import {
  sentaAddress,
  sentaListOf,
  sentaPractice,
  sentaRoles,
  sentaSheet,
  sentaSource,
} from './senta.ts';
import { readFrom } from './words.ts';

const LIST = { practice: 'example', view: 'v08a361263f4a' };
const answer = (body: unknown, status = 200) =>
  vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
  );
const read = async (docs: unknown[]) => {
  const sheet = sentaSheet(docs, LIST);
  return readClients([{ sheet, roles: sentaRoles(sheet) }], {
    source: 'senta',
    vat: 'unknown',
    zeroIsFee: false,
    month: '2026-12',
  });
};
afterEach(() => vi.unstubAllGlobals());

describe('the address of a list', () => {
  it.each([
    'https://example.senta.co/c/l/v08a361263f4a',
    'example.senta.co/c/l/v08a361263f4a?sort=name',
    ' https://example.senta.co/c/l/v08a361263f4a/ ',
  ])('reads %s', (address) => expect(sentaList(address)).toEqual(LIST));

  it.each([
    '',
    'https://example.senta.co/',
    // A client, which would be asked for in the same way.
    'https://example.senta.co/c/l/c08a361263f4a',
    'https://example.senta.co/c/v08a361263f4a',
    'http://example.senta.co/c/l/v08a361263f4a',
    'https://example.senta.co.example.com/c/l/v08a361263f4a',
    'https://senta.co/c/l/v08a361263f4a',
    'https://a.b.senta.co/c/l/v08a361263f4a',
    'https://me:pass@example.senta.co/c/l/v08a361263f4a',
    'https://example.senta.co:8443/c/l/v08a361263f4a',
    'https://example.senta.co/c/l/v08a..%2f..%2fjobs',
  ])('does not read %s', (address) => expect(sentaList(address)).toBeNull());

  it('is kept with what it brought in', () => {
    const source = { practice: sentaPractice(LIST) } as Parameters<typeof sentaListOf>[0];
    expect(sentaListOf(source)).toEqual(LIST);
    expect(sentaList(sentaAddress(LIST))).toEqual(LIST);
    expect(sentaListOf(null)).toBeNull();
  });

  it('is known when it was brought in before, however it is opened', () => {
    const source = (of: Pick<ImportSource, 'source' | 'practice'>): ImportSource => ({
      ...of,
      id: 'one',
      software: null,
      first: 1,
      last: 1,
      clients: 1,
    });
    const mine = source({ source: 'senta', practice: sentaPractice(LIST) });
    const others = [
      source({ source: 'sodium', practice: sentaPractice(LIST) }),
      source({ source: 'senta', practice: sentaPractice({ ...LIST, view: 'v0other' }) }),
      source({ source: 'senta', practice: sentaPractice({ ...LIST, practice: 'other' }) }),
    ];
    const address = sentaList('example.senta.co/c/l/v08a361263f4a?sort=name');
    expect(sentaSource([...others, mine], address)).toBe(mine);
    expect(sentaSource(others, address)).toBeNull();
    expect(sentaSource([mine], null)).toBeNull();
  });

  it('is called a list and not a file', () => {
    expect((['sodium', 'senta', 'file', 'engager'] as const).map(readFrom)).toEqual([
      'account',
      'list',
      'file',
      'file',
    ]);
  });
});

describe('asking Senta', () => {
  it('makes one request, which only reads', async () => {
    const fetch = answer({ docs: [{ title: 'Oak' }] });
    vi.stubGlobal('fetch', fetch);
    expect(await readSentaList(LIST, 'a-key')).toEqual([{ title: 'Oak' }]);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('https://example.senta.co/api/clients/v08a361263f4a');
    expect(init).toMatchObject({
      method: 'GET',
      credentials: 'omit',
      redirect: 'manual',
      headers: { 'x-auth': 'a-key' },
    });
    expect(init?.body).toBeUndefined();
  });

  it.each([
    [401, 'Workspace not recognised', 'key'],
    [403, '', 'key'],
    [429, '', 'busy'],
    [500, '', 'changed'],
    [503, '', 'offline'],
    [200, '<html>Sign in</html>', 'changed'],
    [200, '{"rows":[]}', 'changed'],
  ])('says what went wrong for %i %s', async (status, body, fault) => {
    vi.stubGlobal('fetch', answer(body, status));
    await expect(readSentaList(LIST, 'k')).rejects.toMatchObject({ fault });
  });

  it('does not take an answer that points elsewhere for a lost connection', async () => {
    // As the browser does: it fails, or gives an answer with nothing in it, as it was asked to.
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      if (init.redirect !== 'manual') throw new TypeError('Failed to fetch');
      return { type: 'opaqueredirect', status: 0, ok: false, text: async () => '' };
    });
    vi.stubGlobal('fetch', fetch);
    await expect(readSentaList(LIST, 'k')).rejects.toMatchObject({ fault: 'changed' });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('asks nothing for what is not a list, or once stopped', async () => {
    const fetch = answer({ docs: [] });
    vi.stubGlobal('fetch', fetch);
    await expect(readSentaList({ practice: 'example', view: 'c123' }, 'k')).rejects.toThrow(
      SentaError,
    );
    await expect(readSentaList({ practice: 'evil.com/x', view: LIST.view }, 'k')).rejects.toThrow();
    await expect(readSentaList(LIST, 'k', AbortSignal.abort())).rejects.toMatchObject({
      fault: 'stopped',
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('what the list says', () => {
  it('reads titles, with the fee charged as the payment method says', async () => {
    const got = await read([
      {
        'Client name': 'Oak Ltd',
        State: 'Client',
        'Accounting fees': 120,
        'Payment method': 'Monthly',
      },
      {
        'Client name': 'Ash Ltd',
        State: 'Client',
        'Accounting fees': '£1,200.00',
        'Payment method': 'Annually',
      },
    ]);
    expect(got.source).toBe('senta');
    expect(got.clients.map((c) => c.name)).toEqual(['Oak Ltd', 'Ash Ltd']);
    expect(got.clients.map((c) => c.terms.map((t) => t.frequency))).toEqual([
      ['monthly'],
      ['annual'],
    ]);
  });

  it('reads Senta’s internal names too, and never takes its total for a fee', async () => {
    const got = await read([
      {
        _id: 'c1',
        title: 'Oak',
        clientstate: 'Client',
        total: 900,
        contacts: [{ name: 'x' }],
        vatservice: true,
      },
      { _id: 'c2', title: 'Ash', clientstate: 'Client', total: 0 },
    ]);
    expect(got.clients.map((c) => [c.externalId, c.name])).toEqual([
      ['c1', 'Oak'],
      ['c2', 'Ash'],
    ]);
    expect(got.clients.flatMap((c) => c.terms)).toEqual([]);
    expect(JSON.stringify(got)).not.toContain('900');
  });

  it('leaves the period to the person when the payment method does not give one', () => {
    const sheet = sentaSheet(
      [{ 'Client name': 'Oak', 'Accounting fees': 100, 'Payment method': 'Direct Debit' }],
      LIST,
    );
    expect(sentaRoles(sheet).some((r) => r.is === 'frequency')).toBe(false);
    expect(sentaRoles(sheet)).toContainEqual({ is: 'fee', service: null, every: null });
  });

  it('copes with rows that differ, empty rows and an empty list', () => {
    const sheet = sentaSheet([{ a: 1 }, null, 'x', {}, { b: true, a: null }], LIST);
    expect(sheet).toMatchObject({
      header: ['a', 'b'],
      rows: [
        ['1', ''],
        ['', 'Yes'],
      ],
      lines: [1, 5],
    });
    expect(sentaSheet([], LIST).rows).toEqual([]);
  });
});
