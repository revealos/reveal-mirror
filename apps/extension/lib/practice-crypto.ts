/**
 * The practice key and what is made from it. The key is made on the owner's device and passed to
 * the practice's other Mirrors in an invite code that is pasted into Settings. The code is not a
 * web address on purpose: a key in a link would end up wherever links go, such as browser
 * history, mail scanners and any script on the page it opened. Reveal's server sees only the
 * practice id, a write token derived from the key, and encrypted months it cannot read.
 *
 * Clients are keyed with a separate client salt that stays the same when the owner gives the
 * practice a new code, so a client keeps its key across codes. The salt alone opens nothing.
 */

const ID_BYTES = 16;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const ORG_BYTES = 12;
export const INVITE_PREFIX = 'mirror-practice:';

export function toBase64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const s = atob(
      text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4),
    );
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export interface PracticeSecret {
  /** Random, 128 bits. Names the practice to the server and nothing else. */
  id: string;
  /** Random, 256 bits. Seals the months and proves the right to write. Never sent anywhere. */
  key: string;
  /** Random, 256 bits. Keys clients, and is kept when the practice is given a new code. */
  salt: string;
}

function random(bytes: number): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** A new practice, or, given the current client salt, a new code for the same practice. */
export function newPractice(salt?: string): PracticeSecret {
  return { id: random(ID_BYTES), key: random(KEY_BYTES), salt: salt ?? random(KEY_BYTES) };
}

/** A mark for one addition to a month: random, and never used again. */
export function newMark(): string {
  return random(6);
}

export function inviteCode(secret: PracticeSecret): string {
  return `${INVITE_PREFIX}${secret.id}.${secret.key}.${secret.salt}`;
}

/** Reads an invite code, with or without its prefix. Null when it is not one. */
export function parseInvite(text: string): PracticeSecret | null {
  const trimmed = text.trim();
  const code = trimmed.startsWith(INVITE_PREFIX) ? trimmed.slice(INVITE_PREFIX.length) : trimmed;
  const [id, key, salt, ...rest] = code.split('.');
  if (!id || !key || !salt || rest.length) return null;
  if (
    fromBase64url(id)?.length !== ID_BYTES ||
    fromBase64url(key)?.length !== KEY_BYTES ||
    fromBase64url(salt)?.length !== KEY_BYTES
  )
    return null;
  return { id, key, salt };
}

async function hmacWith(raw: string, purpose: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    fromBase64url(raw) as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${purpose}\u0000${data}`)),
  );
}

function hmac(secret: PracticeSecret, purpose: string, data: string): Promise<Uint8Array> {
  return hmacWith(secret.key, purpose, data);
}

/**
 * The same client's key on every Mirror in the practice, such as `xero.k3Jd…`. Device keys differ
 * from Mirror to Mirror, so the practice total needs one of its own.
 */
export async function practiceOrg(
  secret: Pick<PracticeSecret, 'salt'>,
  provider: string,
  orgCode: string,
): Promise<string> {
  const mac = await hmacWith(secret.salt, 'org', `${provider}\u0000${orgCode}`);
  return `${provider}.${toBase64url(mac.slice(0, ORG_BYTES))}`;
}

/** Proves to the server that a writer holds the key, without sending the key. */
export async function writeToken(secret: PracticeSecret): Promise<string> {
  return toBase64url(await hmac(secret, 'write', secret.id));
}

async function aesKey(secret: PracticeSecret): Promise<CryptoKey> {
  const raw = await hmac(secret, 'encrypt', secret.id);
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

/** Encrypts a month so that it opens only with the key, and only as this practice's month. */
export async function sealMonth(
  secret: PracticeSecret,
  month: string,
  value: unknown,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: new TextEncoder().encode(`${secret.id}|${month}`),
      },
      await aesKey(secret),
      new TextEncoder().encode(JSON.stringify(value)),
    ),
  );
  const out = new Uint8Array(IV_BYTES + sealed.length);
  out.set(iv);
  out.set(sealed, IV_BYTES);
  return toBase64url(out);
}

/** The month, or null when it does not open with this key or is not this practice's month. */
export async function openMonth(
  secret: PracticeSecret,
  month: string,
  ciphertext: string,
): Promise<unknown> {
  const bytes = fromBase64url(ciphertext);
  if (!bytes || bytes.length <= IV_BYTES) return null;
  try {
    const plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.slice(0, IV_BYTES) as BufferSource,
        additionalData: new TextEncoder().encode(`${secret.id}|${month}`),
      },
      await aesKey(secret),
      bytes.slice(IV_BYTES) as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}
