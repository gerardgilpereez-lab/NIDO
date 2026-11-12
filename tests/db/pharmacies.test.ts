import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { startDb, type Db } from './harness';

let db: Db;
let user: string;

beforeAll(async () => {
  db = await startDb();
  user = await db.newUser('a@x.es', 'a');
  // Carga el mismo SQL que se pegará en producción.
  await db.admin.query(readFileSync('supabase/seed/pharmacies-reus.sql', 'utf8'));
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('farmacias', () => {
  it('un usuario con sesión puede leer farmacias y guardias', async () => {
    const ph = await db.as(user, async (q) => (await q('select count(*)::int n from public.pharmacies')).rows[0].n);
    const du = await db.as(user, async (q) => (await q('select count(*)::int n from public.pharmacies_on_duty')).rows[0].n);
    expect(ph).toBe(11);
    expect(du).toBe(3);
  });

  it('un usuario no puede escribir ni borrar', async () => {
    await expect(db.asCommit(user, (q) => q("insert into public.pharmacies (city,name,address,source_url,last_verified_at) values ('X','X','X','x',now())"))).rejects.toThrow();
    await expect(db.asCommit(user, (q) => q("update public.pharmacies set name = 'Z'"))).rejects.toThrow();
    await expect(db.asCommit(user, (q) => q('delete from public.pharmacies_on_duty'))).rejects.toThrow();
  });

  it('el seed es idempotente (recargarlo no duplica)', async () => {
    await db.admin.query(readFileSync('supabase/seed/pharmacies-reus.sql', 'utf8'));
    const n = (await db.admin.query('select count(*)::int n from public.pharmacies')).rows[0].n;
    expect(n).toBe(11);
  });

  it('rechaza guardias con fechas al revés y coordenadas a medias', async () => {
    const id = (await db.admin.query('select id from public.pharmacies limit 1')).rows[0].id;
    await expect(db.admin.query("insert into public.pharmacies_on_duty (pharmacy_id,shift,date_from,date_to,source_url,last_verified_at) values ($1,'day','2026-11-13','2026-11-12','x',now())", [id])).rejects.toThrow();
    await expect(db.admin.query("update public.pharmacies set latitude = 41.15 where id = $1", [id])).rejects.toThrow();
  });

  it('no hay ninguna columna que relacione búsquedas con usuarios ni con ubicaciones', async () => {
    const cols = (await db.admin.query(
      "select column_name c from information_schema.columns where table_schema='public' and table_name in ('pharmacies','pharmacies_on_duty')")).rows.map((r) => r.c);
    expect(cols.some((c: string) => /user|profile|member|household|search|query/.test(c))).toBe(false);
  });
});
