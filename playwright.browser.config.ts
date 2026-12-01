import { defineConfig } from '@playwright/test';
// The listener page in plain browsers (tests/browser), headed (under xvfb on Linux). Run `npm run build` first.
export default defineConfig({
  testDir: 'tests/browser', workers: 1, timeout: 120000, retries: process.env.CI ? 1 : 0, outputDir: 'test-results-browser',
  use: { headless: false },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }, { name: 'firefox', use: { browserName: 'firefox' } }],
});
