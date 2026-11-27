import { defineConfig } from '@playwright/test';
// The installed app on a Windows build machine (the `e2e` job): only tests/app/windows-e2e.spec.ts.
// No retries: the tests change the machine, and a second try would hide what the first one did.
// MINIDJ_E2E_RESULTS names the JSON result file the job uploads.
export default defineConfig({
  testDir: 'tests/app',
  testMatch: 'windows-e2e.spec.ts',
  workers: 1,
  timeout: 120000,
  retries: 0,
  outputDir: 'test-results-e2e',
  reporter: [['list'], ['json', { outputFile: process.env.MINIDJ_E2E_RESULTS ?? 'windows-e2e-results.json' }]],
});
