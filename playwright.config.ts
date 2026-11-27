import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.WM_E2E_PORT ?? 8788);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  use: {
    baseURL: process.env.WM_E2E_BASE_URL ?? `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] }, testMatch: /smoke|a11y/ },
  ],
  webServer: process.env.WM_E2E_BASE_URL
    ? undefined
    : {
        command: `npx tsx scripts/e2e-server.ts --port ${PORT}`,
        url: `http://localhost:${PORT}/api/v1/health`,
        timeout: 180_000,
        reuseExistingServer: !process.env.CI,
        stdout: 'pipe',
      },
});
