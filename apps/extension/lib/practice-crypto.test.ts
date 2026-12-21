import { describe, expect, it } from 'vitest';
import {
  fromBase64url,
  inviteCode,
  newPractice,
  openMonth,
  parseInvite,
  practiceOrg,
  sealMonth,
  writeToken,
} from './practice-crypto.ts';

describe('practice key', () => {
  it('puts the key in an invite code that is not a web address, and reads it back', () => {
    const secret = newPractice();
    expect(fromBase64url(secret.id)?.length).toBe(16);
    expect(fromBase64url(secret.key)?.length).toBe(32);
    expect(fromBase64url(secret.salt)?.length).toBe(32);
    const code = inviteCode(secret);
    expect(code).toBe(`mirror-practice:${secret.id}.${secret.key}.${secret.salt}`);
    expect(code).not.toMatch(/https?:|\/\/|#/);
    expect(parseInvite(code)).toEqual(secret);
    expect(parseInvite(`  ${secret.id}.${secret.key}.${secret.salt}\n`)).toEqual(secret);
  });

  it('refuses anything that is not an invite', () => {
    const { id, key, salt } = newPractice();
    for (const text of [
      '',
      'hello',
      `https://revealos.com/mirror/join#${id}.${key}.${salt}`,
      `mirror-practice:${id}`,
      `${id}.${key}`,
      `${id}.${key}.${salt}.x`,
      `${id}.${key.slice(1)}.${salt}`,
      `${id}.${key}.${salt.slice(1)}`,
      `${id}!.${key}.${salt}`,
    ]) {
      expect(parseInvite(text)).toBeNull();
    }
  });

  it('gives a client the same key on every Mirror with the practice key, and a different one without', async () => {
    const one = newPractice();
    const a = await practiceOrg(one, 'xero', '!abc12');
    expect(a).toMatch(/^xero\.[A-Za-z0-9_-]{16}$/);
    expect(await practiceOrg({ ...one }, 'xero', '!abc12')).toBe(a);
    expect(await practiceOrg(one, 'xero', '!abc13')).not.toBe(a);
    expect(await practiceOrg(newPractice(), 'xero', '!abc12')).not.toBe(a);
  });

  it("keeps a client's key when the practice is given a new code", async () => {
    const one = newPractice();
    const renewed = newPractice(one.salt);
    expect(renewed.id).not.toBe(one.id);
    expect(renewed.key).not.toBe(one.key);
    expect(await practiceOrg(renewed, 'xero', '!abc12')).toBe(
      await practiceOrg(one, 'xero', '!abc12'),
    );
    expect(await writeToken(renewed)).not.toBe(await writeToken(one));
  });

  it('derives a write token that is not the key', async () => {
    const secret = newPractice();
    const token = await writeToken(secret);
    expect(token).toHaveLength(43);
    expect(token).not.toBe(secret.key);
    expect(await writeToken(secret)).toBe(token);
  });
});

describe('sealed months', () => {
  it('opens only with the key, and only as the month it was sealed for', async () => {
    const secret = newPractice();
    const month = { v: 1, month: '2026-12', clients: { 'xero.P': { sales: 60_000 } } };
    const sealed = await sealMonth(secret, '2026-12', month);
    expect(sealed).not.toContain('sales');
    expect(await openMonth(secret, '2026-12', sealed)).toEqual(month);
    expect(await openMonth(secret, '2026-11', sealed)).toBeNull();
    expect(await openMonth(newPractice(), '2026-12', sealed)).toBeNull();
    expect(await openMonth({ ...secret, id: newPractice().id }, '2026-12', sealed)).toBeNull();
    expect(await openMonth(secret, '2026-12', `${sealed.slice(0, -2)}AA`)).toBeNull();
    expect(await sealMonth(secret, '2026-12', month)).not.toBe(sealed);
  });
});
