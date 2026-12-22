import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { clearContact, isEmail, isPhone, loadContact, saveContact } from './contact.ts';
import { DB_NAME, openMirrorDB } from './db.ts';

describe('validation', () => {
  it('accepts plausible emails and phone numbers', () => {
    expect(isEmail('jane@smithandco.co.uk')).toBe(true);
    expect(isEmail('jane@local')).toBe(false);
    expect(isPhone('07700 900123')).toBe(true);
    expect(isPhone('+44 (0)20 7946 0018')).toBe(true);
    expect(isPhone('12345')).toBe(false);
  });
});

describe('stored contact details', () => {
  it('merges what was typed, trims it, and clears on request', async () => {
    const db = await openMirrorDB(`${DB_NAME}-contact`);
    expect(await loadContact(db)).toBeNull();
    await saveContact(db, { name: ' Jane Smith ', email: 'jane@smithandco.co.uk' });
    await saveContact(db, { name: 'Jane Smith', phone: '07700 900123', practice: '' });
    expect(await loadContact(db)).toEqual({
      name: 'Jane Smith',
      email: 'jane@smithandco.co.uk',
      phone: '07700 900123',
    });
    await clearContact(db);
    expect(await loadContact(db)).toBeNull();
  });
});
