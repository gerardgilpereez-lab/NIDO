import { describe, it, expect } from 'vitest';
import es from '../src/messages/es.json';
import ca from '../src/messages/ca.json';
import en from '../src/messages/en.json';

function keys(o: unknown, p = ''): string[] {
  if (o && typeof o === 'object') {
    return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, p ? `${p}.${k}` : k));
  }
  return [p];
}
function values(o: unknown, p = ''): Record<string, string> {
  if (o && typeof o === 'object') {
    return Object.assign({}, ...Object.entries(o as Record<string, unknown>).map(([k, v]) => values(v, p ? `${p}.${k}` : k)));
  }
  return { [p]: String(o) };
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort().join(',');

describe('traducciones', () => {
  for (const [name, msgs] of [['ca', ca], ['en', en]] as const) {
    it(`${name} tiene exactamente las mismas claves que es`, () => {
      expect(keys(msgs).sort()).toEqual(keys(es).sort());
    });
    it(`${name} conserva los marcadores {…} de cada texto`, () => {
      const a = values(es), b = values(msgs);
      for (const k of Object.keys(a)) expect(placeholders(b[k]), k).toBe(placeholders(a[k]));
    });
    it(`${name} no tiene textos vacíos`, () => {
      for (const [k, v] of Object.entries(values(msgs))) expect(v.trim(), k).not.toBe('');
    });
  }
});

describe('actividad reciente', () => {
  it('cada acción de auditoría de las migraciones tiene su texto (no se enseña el código en bruto)', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = new URL('../supabase/migrations/', import.meta.url);
    const actions = new Set<string>();
    for (const f of readdirSync(dir)) {
      const sql = readFileSync(new URL(f, dir), 'utf8');
      for (const m of sql.matchAll(/log_audit\([^,]+,\s*'([a-z_]+\.[a-z_]+)'/g)) actions.add(m[1]);
    }
    const events = (es as { hogar: { events: Record<string, string> } }).hogar.events;
    const missing = [...actions].filter((a) => !(a.replace('.', '_') in events));
    expect(missing).toEqual([]);
  });
});

describe('avisos tras una acción', () => {
  it('cada código de INFO_CODES y ERROR_CODES tiene su texto (no se enseña «messages.x»)', async () => {
    const { INFO_CODES, ERROR_CODES } = await import('../src/lib/messages');
    const m = es as unknown as { messages: Record<string, string>; errors: Record<string, string> };
    expect(INFO_CODES.filter((c) => !(c in m.messages))).toEqual([]);
    expect(ERROR_CODES.filter((c) => !(c in m.errors))).toEqual([]);
  });
});
