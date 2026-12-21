import { PROVIDERS, type Provider, type ProviderId } from '@mirror/core';

/** The accounting applications the person has allowed Mirror on, in the order they are offered. */
export async function allowedApps(): Promise<ProviderId[]> {
  const allowed = await Promise.all(
    PROVIDERS.map((p) => browser.permissions.contains({ origins: [...p.origins] })),
  );
  return PROVIDERS.filter((_, i) => allowed[i]).map((p) => p.id);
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

/** Every site Mirror may be allowed on, for finding open tabs of any allowed application. */
export const APP_ORIGINS: readonly string[] = PROVIDERS.flatMap((p) => p.origins);
