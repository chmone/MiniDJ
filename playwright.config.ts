import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: 'tests/app', workers: 1, timeout: 60000, outputDir: 'test-results' });
