import { describe, expect, it } from 'vitest';
import { RECORD_TYPES, recordFromPage } from './records.ts';

const at = (host: string, pathname: string) => ({ host, pathname, search: '' });

describe('recordFromPage', () => {
  it('reads only the published kinds of record', () => {
    expect(
      recordFromPage(
        'xero',
        at('go.xero.com', '/app/!K7PQ!/invoicing/view/1F0C9D2E-4B5A-4C3D-9E8F-0A1B2C3D4E5F'),
      ),
    ).toEqual({ type: 'invoice', code: '1f0c9d2e-4b5a-4c3d-9e8f-0a1b2c3d4e5f' });
    expect(
      recordFromPage('sage', at('accounts-extra.sageone.com', '/banking/bank_accounts/4010347')),
    ).toEqual({ type: 'bank_account', code: '4010347' });
    expect(recordFromPage('freeagent', at('demo.freeagent.com', '/tax/income_tax/43360'))).toEqual({
      type: 'tax_return',
      code: '43360',
    });
  });

  it('ignores lists, new records, other applications and anything about a person', () => {
    expect(recordFromPage('xero', at('go.xero.com', '/app/!K7PQ!/invoicing/view'))).toBeNull();
    expect(
      recordFromPage('sage', at('accounts-extra.sageone.com', '/banking/bank_accounts')),
    ).toBeNull();
    expect(recordFromPage('xero', at('evil.example', '/tax/income_tax/1'))).toBeNull();
    expect(recordFromPage('freeagent', at('demo.freeagent.com', '/users/12/expenses'))).toBeNull();
  });

  it('never lists a kind of record about a person', () => {
    for (const r of RECORD_TYPES) expect(r.type).not.toMatch(/user|staff|employee|person/);
  });
});
