import { expect, test } from '@playwright/test';

test.describe('páginas públicas y assets de lanzamiento', () => {
  test('portada, privacidad y cabeceras de seguridad', async ({ request }) => {
    const info = await request.get('/info.html');
    expect(info.status()).toBe(200);
    expect(info.headers()['content-security-policy']).toContain("script-src 'self' 'sha256-");
    expect(await info.text()).toContain('Nido');

    const privacy = await request.get('/privacidad.html');
    expect(privacy.status()).toBe(200);
    expect(privacy.headers()['content-security-policy']).toContain("style-src 'self' 'sha256-");
  });

  test('robots, sitemap y favicon', async ({ request }) => {
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Sitemap: https://nidohub.app/sitemap.xml');

    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    expect(await sitemap.text()).toContain('https://nidohub.app/info.html');

    const icon = await request.get('/favicon.ico');
    expect(icon.status()).toBe(200);
    expect(icon.headers()['content-type']).toContain('image');
  });

  test('manifest instalable', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.status()).toBe(200);
    const manifest = await res.json();
    expect(manifest.id).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  });
});

test.describe('página sin conexión', () => {
  test.use({ locale: 'es-ES' });

  test('se sirve y ofrece reintentar', async ({ page }) => {
    await page.goto('/offline.html');
    await expect(page.getByRole('heading', { name: 'Sin conexión' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
  });
});
