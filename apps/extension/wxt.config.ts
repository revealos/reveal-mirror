import { defineConfig } from 'wxt';

// End-to-end tests drive a browser that cannot click the browser's own permission prompt, so the
// test build is granted its stand-in hosts up front and written to a separate folder. Release builds
// never set this, and scripts/check-manifest.mjs checks the release output only.
const e2e = process.env.MIRROR_E2E === '1';
const TEST_HOSTS = [
  'https://go.xero.com/*',
  'https://reporting.xero.com/*',
  'https://payroll.xero.com/*',
  'https://find-and-update.company-information.service.gov.uk/*',
  'https://go.ignitionapp.com/*',
  'https://*.senta.co/*',
  'https://practicemanager.xero.com/*',
  'https://*.karbonhq.com/*',
  'https://app.dext.com/*',
  'https://app.staffology.co.uk/*',
  'https://*.taxdome.com/*',
  'https://*.yourpayroll.co.uk/*',
];

// 'wasm-unsafe-eval' lets smart mode's model run as WebAssembly; it allows no other code.
// connect-src 'self' lets the model page read the model files shipped inside Mirror.
const EXTENSION_PAGES_CSP =
  "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self' https://api.revealos.com/mirror/v1/requests https://api.revealos.com/mirror/v1/practice https://api.revealos.com/mirror/v1/shared";

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  hooks: {
    // The toolbar button shows the panel over the page. The popup is used only where Chrome does
    // not allow that, and is set for that tab when needed.
    'build:manifestGenerated': (_wxt, manifest) => {
      if (manifest.action) delete manifest.action.default_popup;
    },
  },
  ...(e2e ? { outDir: '.output-e2e' } : {}),
  // Chromium 120+ supports modulepreload natively; Vite's polyfill would add a fetch() call.
  vite: () => ({
    build: { modulePreload: { polyfill: false } },
    define: { __MIRROR_E2E__: JSON.stringify(e2e) },
  }),
  manifest: {
    name: 'Mirror by Reveal',
    description:
      'Understand where your practice’s time goes across your accounting software. Measured locally on your device.',
    minimum_chrome_version: '120',
    // activeTab lends Mirror only the tab the user clicks the toolbar button on, so the panel can be
    // shown there; scripting is how it is put into that tab. Neither gives access to any site.
    // offscreen opens the hidden page where smart mode's model runs; it gives no access to sites.
    permissions: ['storage', 'idle', 'alarms', 'activeTab', 'scripting', 'offscreen'],
    // Each provider is enabled separately by the user; one provider may need several hosts.
    // Xero, QuickBooks, Sage and FreeAgent are checked against demo accounts (accounts.sageone.com
    // is Sage's address for plans without the -extra suffix). Companies House is checked against its
    // public register. The applications read by host alone come from each maker's published
    // pages and are listed, with what is read from each, in docs/PRIVACY-MODEL.md.
    optional_host_permissions: [
      'https://go.xero.com/*',
      'https://reporting.xero.com/*',
      'https://payroll.xero.com/*',
      'https://qbo.intuit.com/*',
      'https://app.qbo.intuit.com/*',
      'https://app.sbc.sage.com/*',
      'https://accounts.sageone.com/*',
      'https://accounts-extra.sageone.com/*',
      'https://payroll.sageone.com/*',
      'https://*.freeagent.com/*',
      'https://find-and-update.company-information.service.gov.uk/*',
      'https://ewf.companieshouse.gov.uk/*',
      'https://practicemanager.xero.com/*',
      'https://app.practicemanager.xero.com/*',
      'https://*.karbonhq.com/*',
      'https://*.senta.co/*',
      'https://go.ignitionapp.com/*',
      'https://books.zoho.com/*',
      'https://books.zoho.eu/*',
      'https://books.zoho.uk/*',
      'https://my.freshbooks.com/*',
      'https://app.kashflow.com/*',
      'https://kfc-app.kashflow.com/*',
      'https://app.dext.com/*',
      'https://app.hubdoc.com/*',
      'https://app.getapron.com/*',
      'https://data.autoentry.com/*',
      'https://app.briefcase.so/*',
      'https://app.lightyear.cloud/*',
      'https://app.wellybox.com/*',
      'https://login.getmyinvoices.com/*',
      'https://app.datamolino.com/*',
      'https://app.receipt-bot.com/*',
      'https://capture.withotto.app/*',
      'https://portal.withotto.app/*',
      'https://app.revealos.com/*',
      'https://manager.brightsg.com/*',
      'https://*.engager.app/*',
      'https://usepixie.net/*',
      'https://app.usepixie.net/*',
      'https://app.sodiumhq.com/*',
      'https://*.taxdome.com/*',
      'https://gapp.glideworkpm.com/*',
      'https://go.fyi.app/*',
      'https://ukie.cchifirm.com/*',
      'https://uk.cchifirm.com/*',
      'https://*.accountantspace.co.uk/*',
      'https://www.irisopenspace.co.uk/*',
      'https://app.sageone.com/*',
      'https://app.usevinyl.com/*',
      'https://elements.iris.co.uk/*',
      'https://www.irishub.co.uk/*',
      'https://tax.brightsg.com/*',
      'https://app.capium.com/*',
      'https://appv4.capium.com/*',
      'https://account.capium.com/*',
      'https://live.nomi.co.uk/*',
      'https://accounts.gosimpletax.com/*',
      'https://app.xenonconnect.com/*',
      'https://app.xbert.io/*',
      'https://precision.dext.com/*',
      'https://app.xavier-analytics.com/*',
      'https://my.getmayday.com/*',
      'https://live.getsilverfin.com/*',
      'https://uk.casewarecloud.com/*',
      'https://eu.casewarecloud.com/*',
      'https://*.blackline.com/*',
      'https://www.floqast.app/*',
      'https://eu.floqast.app/*',
      'https://app.staffology.co.uk/*',
      'https://brightpay.cloud/*',
      'https://*.brightpay.com/*',
      'https://*.yourpayroll.co.uk/*',
      'https://secure.employmenthero.com/*',
      'https://app.freshpay.cloud/*',
      'https://app.payfit.com/*',
      'https://app.fathomhq.com/*',
      'https://go.spotlightreporting.com/*',
      'https://my.floatapp.com/*',
      'https://do.futrli.com/*',
      'https://app.futrli.com/*',
      'https://app.joiin.co/*',
      'https://cloud.calxa.com/*',
      'https://app.goproposal.com/*',
      'https://app.usesocket.com/*',
      'https://app.contentsnare.com/*',
      'https://app.docusign.com/*',
      'https://apps.docusign.com/*',
      'https://secure.adobesign.com/*',
      'https://*.adobesign.com/*',
      'https://app.a2xaccounting.com/*',
      'https://app.linkmybooks.com/*',
      'https://go.synder.com/*',
      'https://app.tradebox.co.uk/*',
      'https://my.webgility.com/*',
      'https://portal.webgility.com/*',
      'https://app.clockify.me/*',
      'https://track.toggl.com/*',
      'https://*.harvestapp.com/*',
      'https://app.timecamp.com/*',
      'https://app.timelyapp.com/*',
      'https://portal.memtime.com/*',
    ],
    ...(e2e ? { host_permissions: TEST_HOSTS } : {}),
    // Extension pages may contact one address, and only the request form uses it. The browser
    // blocks any other connection from Mirror's pages, whatever the code says.
    content_security_policy: { extension_pages: EXTENSION_PAGES_CSP },
  },
});
