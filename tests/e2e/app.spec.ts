import { expect, test } from '@playwright/test';

test.describe('app', () => {
  test('la raíz lleva a un idioma y el login carga sin errores de página', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/');
    await expect(page).toHaveURL(/\/info\.html\?lang=(es|ca|en)/);
    await expect(page.locator('html')).toHaveAttribute('lang', /^(es|ca|en)$/);

    await page.goto('/es/login');
    await expect(page.getByRole('heading', { name: 'Entrar en Nido' })).toBeVisible();
    await expect(page.getByLabel('Correo electrónico')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('el service worker muestra la página sin conexión', async ({ page, context }) => {
    await page.goto('/es/login');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);

    await context.setOffline(true);
    try {
      await page.goto('/es/panel');
      await expect(page.getByRole('heading', { name: /Sin conexión|Sense connexió|You're offline/ })).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });
});
