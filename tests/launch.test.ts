import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));

describe('pulido de lanzamiento', () => {
  it('sirve favicon.ico válido y lo declara en el layout', () => {
    const ico = read('public/favicon.ico');
    expect(ico.subarray(0, 6)).toEqual(Buffer.from([0, 0, 1, 0, 1, 0]));
    expect(ico.length).toBeGreaterThan(1000);
    expect(readFileSync(new URL('src/app/[locale]/layout.tsx', root), 'utf8')).toContain("url: '/favicon.ico'");
  });

  it('no se ofrece a los buscadores: sin sitemap y con noindex en cabecera y en las páginas estáticas', () => {
    expect(sitemap()).toEqual([]);
    expect(robots().sitemap).toBeUndefined();
    expect(readFileSync(new URL('next.config.ts', root), 'utf8')).toContain("'noindex, nofollow, noarchive'");
    for (const f of ['info', 'privacidad', 'condiciones']) {
      expect(readFileSync(new URL(`public/${f}.html`, root), 'utf8')).toContain('<meta name="robots" content="noindex, nofollow, noarchive">');
    }
  });

  it('no mete formularios dentro de párrafos (hidratación de /salud)', () => {
    const salud = readFileSync(new URL('src/app/[locale]/hogar/[id]/salud/page.tsx', root), 'utf8');
    expect(salud).not.toContain('<p className="inline">');
    expect(salud).toContain('<div className="inline">');
  });

  it('el manifest identifica la PWA y declara su ámbito', () => {
    const m = manifest();
    expect(m.id).toBe('/');
    expect(m.scope).toBe('/');
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/panel'); // la app de Android abre la aplicación, no la web informativa
    expect(m.icons?.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  it('el primer uso ofrece crear o unirse, y crear lleva al hogar', () => {
    const panel = readFileSync(new URL('src/app/[locale]/panel/page.tsx', root), 'utf8');
    expect(panel).toContain("t('panel.welcome')");
    expect(panel).toContain('onboarding-options');
    const actions = readFileSync(new URL('src/app/[locale]/actions.ts', root), 'utf8');
    expect(actions).toContain('`/hogar/${data}`');
  });

  it('el código de invitación sobrevive a la confirmación del correo', () => {
    const actions = readFileSync(new URL('src/app/[locale]/actions.ts', root), 'utf8');
    expect(actions).toContain('&codigo=${encodeURIComponent(codigo)}');
    const callback = readFileSync(new URL('src/app/[locale]/auth/callback/route.ts', root), 'utf8');
    expect(callback).toContain('/unirse${inviteQuery}');
  });
});
