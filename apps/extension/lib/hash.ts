/**
 * Organisation identifiers are replaced by a keyed hash as soon as they are read. The key is
 * random, generated on this device and never leaves it, so the same organisation always maps to
 * the same value here but the value means nothing anywhere else.
 */

const KEY_BYTES = 32;
const OUTPUT_BYTES = 12;

export function newDeviceKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns a stable, non-reversible key such as `xero.Qm9c…` for one organisation. */
export async function orgKey(
  deviceKey: Uint8Array,
  provider: string,
  orgCode: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    deviceKey as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const data = new TextEncoder().encode(`${provider}\u0000${orgCode}`);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
  return `${provider}.${base64url(mac.slice(0, OUTPUT_BYTES))}`;
}
