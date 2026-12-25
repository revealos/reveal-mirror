/** Addresses Mirror links to. Opening a link is the browser's doing; Mirror sends nothing. */
export const LINKS = {
  email: 'hello@revealos.com',
  mirrorPage: 'https://revealos.com/mirror',
  reveal: 'https://revealos.com',
  pricing: 'https://revealos.com/pricing',
  call: 'https://cal.com/miles-u/30min',
  source: 'https://github.com/revealos/reveal-mirror',
  privacyModel: 'https://github.com/revealos/reveal-mirror/blob/main/docs/PRIVACY-MODEL.md',
} as const;

/** The person who answers requests sent from Mirror. */
export const REPLIER = { name: 'Miles', fullName: 'Miles Udemezue', role: 'founder of Reveal' };

/** A page inside the extension. */
export function pageUrl(
  page:
    | 'clients'
    | 'dashboard'
    | 'help'
    | 'report'
    | 'reveal'
    | 'review'
    | 'settings'
    | 'week'
    | 'welcome',
): string {
  return browser.runtime.getURL(`/${page}.html`);
}
