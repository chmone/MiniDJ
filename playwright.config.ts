import { defineConfig } from '@playwright/test';
// Starting Electron on a build machine has timed out once; retry there, never locally.
// The installed-app spec runs only through playwright.e2e.config.ts: on a Windows GitHub Actions job it
// fails, rather than skips, without an installed app, so it must stay out of this suite.
export default defineConfig({ testDir: 'tests/app', testIgnore: '**/windows-e2e.spec.ts', workers: 1, timeout: 60000, outputDir: 'test-results', retries: process.env.CI ? 2 : 0 });
