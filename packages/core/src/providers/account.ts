import type { PageLocation } from './xero.ts';

/**
 * Signing in, up or out, wherever it sits in the address: `/login`, `/users/sign_in`,
 * `/Signin.aspx`, `/seclogin`, `/sso-sign-out`, `/Account/LogOn`.
 */
const SIGN =
  /(?:^|[/-])(?:sign[-_/]?(?:in|up|out)|(?:sec)?log[-_]?(?:in|on|out)\d?|signups?)(?:\.[a-z]{2,4}|-oidc)?(?:[/;]|$)/i;

/** Resetting a password: `/reset-password`, `/Account/ForgotPassword`, `/users/password/edit`. */
const PASSWORD =
  /(?:^|[/-])(?:(?:forgot(?:ten)?|reset)[-_]?password|password[-_/](?:reset|new|edit|forgot(?:ten)?))(?:\.[a-z]{2,4})?(?:[/;]|$)/i;

/**
 * Registering or resetting. These words also name real work ("asset register"), so they count
 * only at the start of the address, alone or under a folder such as `/auth`.
 */
const START =
  /^\/(?:(?:auth|accounts?|users?|identity)\/)?(?:register|registration|reset|sessions?\/new)(?:\/|$)/i;

const isAccountPath = (path: string) => SIGN.test(path) || PASSWORD.test(path) || START.test(path);

/** The route an application keeps after `#`, as a path, or null when the part after `#` is not one. */
export function hashRoute(loc: PageLocation): string | null {
  const route = /^#!?(\/[^?]*)/.exec(loc.hash ?? '')?.[1];
  return route ?? null;
}

/** Whether a page is for signing in, signing up, signing out or resetting a password: not work. */
export function isAccountPage(loc: PageLocation): boolean {
  const route = hashRoute(loc);
  return isAccountPath(loc.pathname) || (route !== null && isAccountPath(route));
}

/** An address no folder or file name can appear in: one word, or SharePoint's own pages. */
const FIXED = /^\/[^/]+\/?$|\/_layouts\/\d+\/[^/]+$/i;

/**
 * The same for an application that puts the person's own folder and file names in its addresses,
 * where `/home/Clients/Login` is a folder. Only addresses that cannot hold such a name count.
 */
export function isFileStoreAccountPage(loc: PageLocation): boolean {
  return FIXED.test(loc.pathname) && isAccountPath(loc.pathname);
}
