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
