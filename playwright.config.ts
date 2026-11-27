import { defineConfig } from '@playwright/test';
// Starting Electron on a build machine has timed out once; retry there, never locally.
export default defineConfig({ testDir: 'tests/app', workers: 1, timeout: 60000, outputDir: 'test-results', retries: process.env.CI ? 2 : 0 });
