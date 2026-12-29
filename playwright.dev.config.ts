import { defineConfig, devices } from '@playwright/test';
import { appOrigin, devApi, devSupabase } from './e2e/dev/config';

if (process.env.VITE_API_BASE_URL !== devApi || process.env.VITE_SUPABASE_URL !== devSupabase) {
  throw new Error('DEV URL guard failed before server startup or sign-in');
}

export default defineConfig({
  outputDir: './playwright/.auth/results',
  testDir: './e2e/dev', testMatch: 'smoke.spec.ts', workers: 1, retries: 0, reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: appOrigin, trace: 'off', video: 'off', screenshot: 'off' },
  webServer: {
    command: 'npm run dev -- --host localhost --port 8081 --strictPort',
    url: appOrigin, reuseExistingServer: false,
    env: { E2E_EMAIL: '', E2E_PASSWORD: '' },
  },
});
