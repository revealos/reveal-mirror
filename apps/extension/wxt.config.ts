import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Chromium 120+ supports modulepreload natively; Vite's polyfill would add a fetch() call.
  vite: () => ({ build: { modulePreload: { polyfill: false } } }),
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
  },
});
