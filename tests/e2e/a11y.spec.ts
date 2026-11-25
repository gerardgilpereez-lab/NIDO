import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Axe inyecta su propio script: el CSP con nonce de la app lo bloquearía.
test.use({ bypassCSP: true });

test.describe('accesibilidad (WCAG 2.1 A/AA)', () => {
  for (const path of ['/info.html', '/privacidad.html', '/es/login', '/es/registro']) {
    test(`${path} sin violaciones críticas ni graves`, async ({ page }) => {
      await page.goto(path);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const serious = results.violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id} (${v.nodes.length})`);
      expect(serious, `${path}: ${JSON.stringify(results.violations.map((v) => v.id))}`).toEqual([]);
    });
  }
});

test.describe('accesibilidad en modo noche', () => {
  for (const path of ['/info.html', '/es/login']) {
    test(`${path} sin violaciones críticas ni graves en modo noche`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto(path);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const serious = results.violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id} (${v.nodes.length})`);
      expect(serious, `${path}: ${JSON.stringify(results.violations.map((v) => v.id))}`).toEqual([]);
    });
  }
});

test.describe('accesibilidad en pantallas autenticadas', () => {
  test('Hoy y Compra sin violaciones críticas ni graves', async ({ page }) => {
    await page.goto('/es/login');
    await page.getByLabel('Correo electrónico').fill(`owner-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`);
    await page.getByLabel('Contraseña').fill('password12345');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.waitForURL(/\/es\/panel/);
    await page.getByLabel('Nombre del hogar').fill('Hogar accesible');
    await page.getByRole('button', { name: 'Crear hogar' }).click();
    await page.waitForURL(/\/es\/hogar\//);
    const u = new URL(page.url());

    for (const path of [u.pathname, `${u.pathname}/compra`]) {
      await page.goto(path);
      await page.locator('main h1').waitFor();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const serious = results.violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id} (${v.nodes.length})`);
      expect(serious, `${path}: ${JSON.stringify(results.violations.map((v) => v.id))}`).toEqual([]);
    }
  });
});
