import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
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

  it('publica robots.txt y sitemap.xml solo de las páginas públicas', () => {
    const r = robots();
    expect(r.sitemap).toBe('https://nidohub.app/sitemap.xml');
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rules.allow).toContain('/info.html');
    expect(rules.disallow).toContain('/*/panel');
    const urls = sitemap().map((entry) => entry.url);
    expect(urls).toEqual(['https://nidohub.app/info.html', 'https://nidohub.app/privacidad.html']);
  });

  it('no mete formularios dentro de párrafos (hidratación de /salud)', () => {
    const salud = readFileSync(new URL('src/app/[locale]/hogar/[id]/salud/page.tsx', root), 'utf8');
    expect(salud).not.toContain('<p className="inline">');
    expect(salud).toContain('<div className="inline">');
  });
});
