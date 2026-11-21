import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Compilación de producción: así se prueban también las cabeceras CSP y el service worker reales.
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `${baseURL}/info.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    // Sin Supabase real: las pruebas de humo solo tocan páginas públicas y el login.
    env: {
      NEXT_PUBLIC_SUPABASE_URL: 'https://ci.invalid.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ci-placeholder-key-0000000000',
      NEXT_PUBLIC_SITE_URL: baseURL,
    },
  },
});
