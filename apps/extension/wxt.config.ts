import { defineConfig } from 'wxt';

// End-to-end tests drive a browser that cannot click the browser's own permission prompt, so the
// test build is granted the Xero hosts up front and written to a separate folder. Release builds
// never set this, and scripts/check-manifest.mjs checks the release output only.
const e2e = process.env.MIRROR_E2E === '1';
const XERO_TEST_HOSTS = [
  'https://go.xero.com/*',
  'https://reporting.xero.com/*',
  'https://payroll.xero.com/*',
];

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  ...(e2e ? { outDir: '.output-e2e' } : {}),
  // Chromium 120+ supports modulepreload natively; Vite's polyfill would add a fetch() call.
  vite: () => ({
    build: { modulePreload: { polyfill: false } },
    define: { __MIRROR_E2E__: JSON.stringify(e2e) },
  }),
  manifest: {
    name: 'Mirror',
    description:
      'Understand where your practice’s time goes across your accounting software. Measured locally on your device.',
    minimum_chrome_version: '120',
    permissions: ['storage', 'idle', 'alarms'],
    // Each provider is enabled separately by the user; one provider may need several hosts.
    // Xero is verified against the demo company. The other patterns are still to be checked
    // against live accounts before release; see scripts/approved-permissions.json.
    optional_host_permissions: [
      'https://go.xero.com/*',
      'https://reporting.xero.com/*',
      'https://payroll.xero.com/*',
      'https://*.freeagent.com/*',
      'https://app.briefcase.so/*',
      'https://qbo.intuit.com/*',
      'https://app.qbo.intuit.com/*',
      'https://accounting.sage.com/*',
    ],
    ...(e2e ? { host_permissions: XERO_TEST_HOSTS } : {}),
  },
});
