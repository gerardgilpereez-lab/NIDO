import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

describe('idioma de los avisos push', () => {
  it('la app guarda el idioma por RPC, no con UPDATE directo a profiles', () => {
    const layout = read('src/app/[locale]/layout.tsx');
    expect(layout).toContain("supabase.rpc('set_my_locale'");
    expect(layout).not.toMatch(/from\(['"]profiles['"]\)\.update/);
  });

  it('la migración limita la RPC a la persona autenticada y a los tres idiomas', () => {
    const sql = read('supabase/migrations/0050_set_my_locale.sql');
    expect(sql).toMatch(/create or replace function public\.set_my_locale\(p_locale text\)/);
    expect(sql).toContain('security definer');
    expect(sql).toContain('auth.uid() is null');
    expect(sql).toContain("p_locale not in ('es', 'ca', 'en')");
    expect(sql).toContain('where id = auth.uid()');
    expect(sql).toMatch(/revoke all on function public\.set_my_locale\(text\) from public, anon;/);
    expect(sql).toMatch(/grant execute on function public\.set_my_locale\(text\) to authenticated;/);
  });
});
