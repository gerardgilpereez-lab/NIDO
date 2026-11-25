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

test.describe('banco visual de la portada', () => {
  test('las fotografías se sirven desde /images', async ({ request }) => {
    for (const name of ['hero-woman.png', 'living-room.png', 'dog.png', 'couple.png']) {
      const res = await request.get(`/images/${name}`);
      expect(res.status(), name).toBe(200);
    }
  });
});

test.describe('tipografía', () => {
  test('Newsreader y Jakarta se sirven desde el propio dominio', async ({ page }) => {
    await page.goto('/es/login');
    const loaded = await page.evaluate(async () => {
      const check = async (url: string) => {
        const face = new FontFace('Probe', `url(${url})`);
        try { await face.load(); return true; } catch { return false; }
      };
      return [await check('/fonts/newsreader-latin.woff2'), await check('/fonts/jakarta-latin.woff2')];
    });
    expect(loaded).toEqual([true, true]);
  });
});

test.describe('CSP de la app', () => {
  test('usa nonce por petición y no unsafe-inline', async ({ request }) => {
    const response = await request.get('/es/login');
    const csp = response.headers()['content-security-policy'] ?? '';
    expect(csp).toContain("'nonce-");
    expect(csp).not.toContain("'unsafe-inline'");

    // El navegador oculta el atributo nonce en el DOM, así que se comprueba en el HTML servido.
    const html = await response.text();
    expect(html).toMatch(/<script[^>]*nonce="[A-Za-z0-9+/=_-]+"/);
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
