import { defineConfig, devices } from '@playwright/test';
import { appOrigin, devApi, devSupabase, proxyPath } from './e2e/dev/config';

if (process.env.VITE_API_BASE_URL !== devApi || process.env.VITE_SUPABASE_URL !== devSupabase) {
  throw new Error('DEV URL guard failed before server startup or sign-in');
}

export default defineConfig({
  outputDir: './playwright/.auth/results',
  testDir: './e2e/dev', workers: 1, retries: 0, reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: appOrigin, trace: 'off', video: 'off', screenshot: 'off' },
  webServer: {
    command: 'vite --config vite.e2e-dev.config.ts',
    url: appOrigin, reuseExistingServer: false,
    env: { E2E_EMAIL: '', E2E_PASSWORD: '', VITE_API_BASE_URL: proxyPath },
  },
});
