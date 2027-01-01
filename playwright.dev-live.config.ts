import { defineConfig } from '@playwright/test';
import dev from './playwright.dev.config';

export default defineConfig({
  ...dev,
  testMatch: 'live.spec.ts',
  reporter: './e2e/dev/live-report.ts',
  quiet: true,
  preserveOutput: 'never',
  expect: { timeout: 15_000 },
});
