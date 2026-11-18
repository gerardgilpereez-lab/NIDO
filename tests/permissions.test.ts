import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACTIONS, CAREGIVER_HARD_DENY, MODULES, can, matrixRows } from '../src/lib/permissions';

// El seed de `role_permissions` se reparte entre la migración base (0002) y, al añadir un
// módulo nuevo (p. ej. `income` en la Fase 1 de Economía), la migración que lo introduce —
// las migraciones ya aplicadas no se editan. Cada bloque va marcado con
// `-- BEGIN ... role_permissions seed` / `-- END ... role_permissions seed`.
function seedRowsFromMigrations(): string[] {
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort();
  const rows: string[] = [];
  for (const file of files) {
    const sql = readFileSync(`supabase/migrations/${file}`, 'utf8');
    const blocks = [...sql.matchAll(/-- BEGIN .*role_permissions seed([\s\S]*?)-- END .*role_permissions seed/g)];
    for (const block of blocks) {
      rows.push(...[...block[1].matchAll(/\('(\w+)', '(\w+)', '(\w+)'\)/g)].map((m) => m.slice(1, 4).join('|')));
    }
  }
  return rows.sort();
}

describe('matriz de permisos', () => {
  it('el seed SQL coincide exactamente con la matriz de TypeScript', () => {
    const fromSql = seedRowsFromMigrations();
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
