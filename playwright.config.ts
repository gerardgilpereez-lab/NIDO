import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const MOCK_PORT = 3101;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Supabase de pruebas en memoria: permite recorrer los flujos autenticados sin
      // tocar el proyecto real ni necesitar secretos.
      command: `node tests/e2e/mock-supabase.mjs`,
      url: `http://127.0.0.1:${MOCK_PORT}/auth/v1/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { MOCK_SUPABASE_PORT: String(MOCK_PORT) },
    },
    {
      // Compilación de producción: así se prueban también las cabeceras CSP y el service worker reales.
      // El wrapper aparta .env.local para que Next no apunte al Supabase real.
      command: `node tests/e2e/next-server.mjs`,
      url: `${baseURL}/info.html`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { E2E_PORT: String(PORT), MOCK_SUPABASE_PORT: String(MOCK_PORT) },
    },
  ],
});
