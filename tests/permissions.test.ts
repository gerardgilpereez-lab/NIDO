import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACTIONS, CAREGIVER_HARD_DENY, MODULES, can, matrixRows } from '../src/lib/permissions';

describe('matriz de permisos', () => {
  it('el seed SQL coincide exactamente con la matriz de TypeScript', () => {
    const sql = readFileSync('supabase/migrations/0002_permissions_invitations.sql', 'utf8');
    const block = sql.split('-- BEGIN role_permissions seed')[1].split('-- END role_permissions seed')[0];
    const fromSql = [...block.matchAll(/\('(\w+)', '(\w+)', '(\w+)'\)/g)].map((m) => m.slice(1, 4).join('|')).sort();
    const fromTs = matrixRows().map((r) => r.join('|')).sort();
    expect(fromSql).toEqual(fromTs);
  });

  it('un cuidador nunca accede a gastos, miembros ni ajustes, ni con permisos extra', () => {
    for (const m of CAREGIVER_HARD_DENY) {
      for (const a of ACTIONS) {
        expect(can('caregiver_guest', m, a, [{ module: m, action: a, allowed: true }])).toBe(false);
      }
    }
  });

  it('un cuidador no tiene nada por defecto, pero puede recibir salud explícitamente', () => {
    for (const m of MODULES) for (const a of ACTIONS) expect(can('caregiver_guest', m, a)).toBe(false);
    expect(can('caregiver_guest', 'health', 'view', [{ module: 'health', action: 'view', allowed: true }])).toBe(true);
  });

  it('la administración de miembros no es delegable', () => {
    expect(can('adult', 'members', 'admin', [{ module: 'members', action: 'admin', allowed: true }])).toBe(false);
    expect(can('administrator', 'members', 'admin')).toBe(true);
  });

  it('el adolescente no ve gastos; el adulto sí; salud requiere permiso explícito', () => {
    expect(can('teen', 'expenses', 'view')).toBe(false);
    expect(can('adult', 'expenses', 'view')).toBe(true);
    expect(can('adult', 'health', 'view')).toBe(false);
    expect(can('owner', 'health', 'view', [{ module: 'health', action: 'view', allowed: false }])).toBe(true);
  });
});
