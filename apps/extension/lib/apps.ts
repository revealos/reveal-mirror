import { PROVIDERS, type Provider, type ProviderId, providerById } from '@mirror/core';

/** The accounting applications the person has allowed Mirror on, in the order they are offered. */
export async function allowedApps(): Promise<ProviderId[]> {
  const allowed = await Promise.all(
    PROVIDERS.map((p) => browser.permissions.contains({ origins: [...p.origins] })),
  );
  return PROVIDERS.filter((_, i) => allowed[i]).map((p) => p.id);
}

/**
 * Whether the person has allowed Mirror on the site at this address. Being able to see a tab's
 * address is not enough: clicking the toolbar button lends Mirror whichever tab is in front.
 *
 * A practice's own Senta address can be allowed for a moment to read its client list. That is not
 * leave to measure it, so Senta counts only where it is allowed as an application.
 */
export async function allowedAt(address: string | undefined): Promise<boolean> {
  if (!address) return false;
  try {
    const { hostname } = new URL(address);
    const senta = hostname.endsWith('.senta.co') ? providerById('senta') : undefined;
    const origins = senta ? [...senta.origins] : [`https://${hostname}/*`];
    return await browser.permissions.contains({ origins });
  } catch {
    return false;
  }
}

/** Held while a client list is read from Senta. The browser lets go of it if the page is closed. */
const READING_SENTA = 'reading-senta';

/**
 * Lets Mirror read one practice's Senta address while `read` runs, and not after. Call it straight
 * from a click: the browser shows its question only then. False when the person did not agree.
 */
export async function withSentaAccess(practice: string, read: () => Promise<void>) {
  let finish = () => {};
  const finished = new Promise<void>((done) => {
    finish = done;
  });
  // Asked for first: agreeing can start the background, which gives up access nothing is using.
  const held = navigator.locks.request(READING_SENTA, { mode: 'shared' }, () => finished);
  try {
    const site = { origins: [`https://${practice}.senta.co/*`] };
    if (!(await browser.permissions.request(site))) return false;
    await read();
    return true;
  } finally {
    finish();
    await held;
    await dropSentaAccess();
  }
}

/**
 * Gives up any practice's Senta address the browser still lets Mirror read, as when the page was
 * closed part way, unless a list is being read now. Senta as an application Mirror measures is
 * allowed by another name, and stays.
 */
export async function dropSentaAccess(): Promise<void> {
  await navigator.locks.request(READING_SENTA, { ifAvailable: true }, async (free) => {
    if (!free) return;
    const { origins = [] } = await browser.permissions.getAll().catch(() => ({ origins: [] }));
    const own = origins.filter((o) => /^https:\/\/[a-z0-9-]+\.senta\.co\/\*$/.test(o));
    if (own.length > 0) await browser.permissions.remove({ origins: own }).catch(() => false);
  });
}

/** Whether Mirror is allowed on at least one accounting application. */
export async function anyAppAllowed(): Promise<boolean> {
  return (await allowedApps()).length > 0;
}

/**
 * Asks the browser to allow one application. Call it straight from a click: the browser shows its
 * own prompt only then. True when the person agreed.
 */
export function allowApp(provider: Provider): Promise<boolean> {
  return browser.permissions.request({ origins: [...provider.origins] });
}

/**
 * Asks the browser to allow several applications in one prompt, which names every site. Call it
 * straight from a click. True when the person agreed.
 */
export function allowApps(providers: readonly Provider[]): Promise<boolean> {
  return browser.permissions.request({ origins: providers.flatMap((p) => p.origins) });
}

/** Stops Mirror reading an application's pages. Time already measured stays until deleted. */
export function removeApp(provider: Provider): Promise<boolean> {
  return browser.permissions.remove({ origins: [...provider.origins] });
}
