import type { MirrorDB } from './db.ts';

/** Details a person typed into a request, kept on this computer so they need not type them again. */
export interface ContactDetails {
  name: string;
  email?: string;
  phone?: string;
  practice?: string;
  role?: string;
}

const KEY = 'contact';

export function isEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());
}

/** At least nine digits once spaces, dashes, brackets and a leading + are ignored. */
export function isPhone(text: string): boolean {
  const digits = text.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  return /^\d{9,15}$/.test(digits);
}

function clean(details: ContactDetails): ContactDetails {
  const out: ContactDetails = { name: details.name.trim() };
  for (const key of ['email', 'phone', 'practice', 'role'] as const) {
    const value = details[key]?.trim();
    if (value) out[key] = value;
  }
  return out;
}

export async function loadContact(db: MirrorDB): Promise<ContactDetails | null> {
  const value = (await db.get('meta', KEY)) as ContactDetails | undefined;
  return value?.name ? value : null;
}

/** Keeps what was typed, merged over anything kept before. */
export async function saveContact(db: MirrorDB, details: ContactDetails): Promise<void> {
  const before = (await loadContact(db)) ?? { name: '' };
  await db.put('meta', clean({ ...before, ...details }), KEY);
}

export async function clearContact(db: MirrorDB): Promise<void> {
  await db.delete('meta', KEY);
}
