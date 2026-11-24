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
