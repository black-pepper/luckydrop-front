import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/visual',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: 'http://[::1]:4173', timezoneId: 'Asia/Seoul', locale: 'ko-KR',
    trace: 'off', video: 'off', screenshot: 'off', serviceWorkers: 'block',
  },
  expect: { toHaveScreenshot: { animations: 'disabled', caret: 'hide', scale: 'css' } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: 'npm run dev -- --host ::1 --port 4173 --strictPort',
    url: 'http://[::1]:4173', reuseExistingServer: false,
    env: { VITE_API_BASE_URL: 'https://api.mock.invalid', VITE_SUPABASE_URL: 'https://mock.supabase.co', VITE_SUPABASE_ANON_KEY: 'mock-anon-key' },
  },
});
