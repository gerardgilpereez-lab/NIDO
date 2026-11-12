import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

type Seed = { pharmacies: Array<{ name: string; address: string; phone?: string; is_24h?: boolean; hours: Record<string, string[][]> }>; on_duty: Array<{ pharmacy: string; shift: string; date_from: string }> };
const seed = JSON.parse(readFileSync('supabase/seed/pharmacies-reus.json', 'utf8')) as Seed;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const dupes = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);

describe('seed de farmacias', () => {
  it('no repite nombres, teléfonos ni direcciones', () => {
    expect(dupes(seed.pharmacies.map((p) => norm(p.name)))).toEqual([]);
    expect(dupes(seed.pharmacies.map((p) => p.phone ?? '').filter(Boolean))).toEqual([]);
    expect(dupes(seed.pharmacies.map((p) => norm(p.address)))).toEqual([]);
  });
  it('cada guardia apunta a una farmacia existente y no se repite', () => {
    const names = new Set(seed.pharmacies.map((p) => p.name));
    for (const d of seed.on_duty) expect(names.has(d.pharmacy), d.pharmacy).toBe(true);
    expect(dupes(seed.on_duty.map((d) => `${d.pharmacy}|${d.shift}|${d.date_from}`))).toEqual([]);
  });
  it('toda farmacia tiene horario o es de 24 horas', () => {
    for (const p of seed.pharmacies) expect(p.is_24h || Object.keys(p.hours).length > 0, p.name).toBe(true);
  });
});
