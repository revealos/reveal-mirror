/** Addresses Mirror links to. Opening a link is the browser's doing; Mirror sends nothing. */
export const LINKS = {
  email: 'hello@revealos.com',
  mirrorPage: 'https://revealos.com/mirror',
  guide: 'https://revealos.com/mirror/guide',
  reveal: 'https://revealos.com',
  source: 'https://github.com/revealos/reveal-mirror',
  privacyModel: 'https://github.com/revealos/reveal-mirror/blob/main/docs/PRIVACY-MODEL.md',
} as const;

/** The person who answers requests sent from Mirror. */
export const REPLIER = { name: 'Miles', fullName: 'Miles Udemezue', role: 'founder of Reveal' };

/** A page inside the extension. */
export function pageUrl(page: 'dashboard' | 'help' | 'reveal' | 'settings'): string {
  return browser.runtime.getURL(`/${page}.html`);
}
