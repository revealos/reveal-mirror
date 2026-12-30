import { existsSync } from 'node:fs';
import { defineConfig } from 'wxt';

// End-to-end tests drive a browser that cannot click the browser's own permission prompt, so the
// test build is granted its stand-in hosts up front and written to a separate folder. Release builds
// never set this, and scripts/check-manifest.mjs checks the release output only.
const e2e = process.env.MIRROR_E2E === '1';
// The comparison service has no public address yet. This gives one to the test build only, and only
// on this computer, so that no other build, a fork's included, can be pointed at real figures.
const bench = process.env.MIRROR_BENCH_URL ?? '';
if (bench && !(e2e && /^http:\/\/127\.0\.0\.1:\d{2,5}\/mirror\/v1\/benchmarks$/.test(bench))) {
  throw new Error('MIRROR_BENCH_URL is for the test build, with an address on this computer');
}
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
  'https://*.engager.app/*',
  'https://*.yourpayroll.co.uk/*',
  'https://mail.google.com/*',
  'https://*.sharepoint.com/*',
  'https://www.tax.service.gov.uk/*',
  'https://api.sodiumhq.com/*',
];

// 'wasm-unsafe-eval' lets Mirror's two models run as WebAssembly; it allows no other code.
// connect-src 'self' lets the model page read the model files shipped inside Mirror.
const EXTENSION_PAGES_CSP = `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self' https://api.revealos.com/mirror/v1/requests https://api.revealos.com/mirror/v1/practice https://api.sodiumhq.com/tenants https://api.sodiumhq.com/tenants/ https://*.senta.co/api/clients/${
  bench ? ` ${bench}/contribute ${bench}/releases` : ''
}`;

// Transformers.js points its WebAssembly runtime at a public CDN until told otherwise. Mirror ships
// the runtime and sets both paths itself (entrypoints/offscreen), so that branch is taken out of
// the build: nothing in the package refers to code from anywhere else.
const RUNTIME_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@';
const withoutRuntimeCdn = {
  name: 'mirror:without-runtime-cdn',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/@huggingface\/transformers\/dist\/transformers\.web\.js/.test(id)) return;
    const address = code.indexOf(RUNTIME_CDN);
    const start = code.lastIndexOf('if (', address);
    const end = code.indexOf('ONNX_ENV.wasm.proxy = false', address);
    if (address < 0 || start < 0 || end < 0 || end - start > 2000) {
      throw new Error('Transformers.js has changed: check how it finds its WebAssembly runtime');
    }
    return { code: code.slice(0, start) + code.slice(end), map: null };
  },
};

// The library also carries a larger runtime, for graphics cards, that Mirror does not use: its models
// run on the processor, with the plain runtime named in entrypoints/offscreen/main.ts.
const withoutLargeRuntime = {
  name: 'mirror:without-large-runtime',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/onnxruntime-web\/dist\/ort\.[\w.]+\.mjs/.test(id)) return;
    const address =
      /new URL\("ort-wasm-simd-threaded\.asyncify\.wasm",\s*import\.meta\.url\)\.href/g;
    if (!address.test(code)) return;
    return { code: code.replace(address, '""'), map: null };
  },
};

/** Whether the model that reads typed questions is among the files. Mirror works without it. */
const reader = existsSync(
  new URL('./public/models/mirror/question-reader/config.json', import.meta.url),
);

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  hooks: {
    // The toolbar button shows the panel over the page. The popup is used only where Chrome does
    // not allow that, and is set for that tab when needed.
    'build:manifestGenerated': (_wxt, manifest) => {
      if (manifest.action) delete manifest.action.default_popup;
    },
  },
  ...(e2e ? { outDir: bench ? '.output-bench' : '.output-e2e' } : {}),
  // Chromium 120+ supports modulepreload natively; Vite's polyfill would add a fetch() call.
  vite: () => ({
    plugins: [withoutRuntimeCdn, withoutLargeRuntime],
    build: { modulePreload: { polyfill: false } },
    define: {
      __MIRROR_E2E__: JSON.stringify(e2e),
      __MIRROR_BENCH__: JSON.stringify(bench),
      __MIRROR_READER__: JSON.stringify(reader),
    },
  }),
  manifest: {
    name: 'Mirror by Reveal',
    description:
      'Understand where your practice’s time goes across your accounting software. Measured locally on your device.',
    minimum_chrome_version: '120',
    // activeTab lends Mirror only the tab the user clicks the toolbar button on, so the panel can be
    // shown there; scripting is how it is put into that tab. Neither gives access to any site.
    // offscreen opens the hidden page where Mirror's two models run; it gives no access to sites.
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
      // Not a site Mirror reads: it is asked for only when the owner connects Sodium, and used by
      // lib/net/sodium.ts alone.
      'https://api.sodiumhq.com/*',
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
      'https://console.adfin.com/*',
      'https://manage.gocardless.com/*',
      'https://dashboard.stripe.com/*',
      'https://app.telleroo.com/*',
      'https://secure.modulrfinance.com/*',
      'https://app.modulrfinance.com/*',
      'https://app.approvalmax.com/*',
      'https://app.pleo.io/*',
      'https://manage.soldo.com/*',
      'https://app.spendesk.com/*',
      'https://app.smartsearch.com/*',
      'https://1.amlcc.com/*',
      'https://platform.xamatech.com/*',
      'https://portal.credas.com/*',
      'https://portal.thirdfort.com/*',
      'https://secure.veriphy.co.uk/*',
      'https://mail.google.com/*',
      'https://outlook.office.com/*',
      'https://outlook.office365.com/*',
      'https://outlook.cloud.microsoft/*',
      'https://outlook.live.com/*',
      'https://teams.microsoft.com/*',
      'https://teams.cloud.microsoft/*',
      'https://teams.live.com/*',
      'https://web.whatsapp.com/*',
      'https://app.slack.com/*',
      'https://app.zoom.us/*',
      'https://meet.google.com/*',
      'https://app.ringcentral.com/*',
      'https://app.circleloop.com/*',
      'https://*.sharepoint.com/*',
      'https://excel.cloud.microsoft/*',
      'https://word.cloud.microsoft/*',
      'https://m365.cloud.microsoft/*',
      'https://onedrive.cloud.microsoft/*',
      'https://onedrive.live.com/*',
      'https://docs.google.com/*',
      'https://drive.google.com/*',
      'https://www.dropbox.com/*',
      'https://acrobat.adobe.com/*',
      'https://documentcloud.adobe.com/*',
      'https://app.notion.com/*',
      'https://admin.shopify.com/*',
      'https://www.ebay.co.uk/*',
      'https://app.squareup.com/*',
      'https://me.sumup.com/*',
      'https://www.tax.service.gov.uk/*',
    ],
    ...(e2e ? { host_permissions: TEST_HOSTS } : {}),
    // Extension pages may contact these addresses alone. The browser blocks any other connection
    // from Mirror's pages, whatever the code says.
    content_security_policy: { extension_pages: EXTENSION_PAGES_CSP },
  },
});
