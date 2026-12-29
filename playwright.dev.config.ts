import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/dev', workers: 1, retries: 0, reporter: 'list',
  use: { ...devices['Desktop Chrome'], baseURL: 'http://[::1]:4174', trace: 'off', video: 'off', screenshot: 'off' },
  webServer: {
    command: 'npm run dev -- --host ::1 --port 4174 --strictPort',
    url: 'http://[::1]:4174', reuseExistingServer: false,
    env: { E2E_EMAIL: '', E2E_PASSWORD: '' },
  },
});
