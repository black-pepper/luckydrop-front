import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/mock',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: { baseURL: 'http://[::1]:4173', ...devices['Desktop Chrome'], trace: 'off', video: 'off', screenshot: 'off', serviceWorkers: 'block' },
  webServer: {
    command: 'npm run dev -- --host ::1 --port 4173 --strictPort',
    url: 'http://[::1]:4173', reuseExistingServer: false,
    env: { VITE_API_BASE_URL: 'https://api.mock.invalid', VITE_SUPABASE_URL: 'https://mock.supabase.co', VITE_SUPABASE_ANON_KEY: 'mock-anon-key' },
  },
});
