import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let owner: string, admin: string, hid: string;

beforeAll(async () => {
  db = await startDb();
  [owner, admin] = await Promise.all(['o', 'a'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'administrator'::public.household_role,72,null) as c", [hid])).rows[0].c);
  await db.asCommit(admin, (q) => q('select public.accept_invitation($1)', [code]));
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('endurecimiento', () => {
  it('ni el propietario ni un administrador pueden escribir households directamente', async () => {
    for (const u of [owner, admin]) {
      const n = await db.asCommit(u, async (q) => (await q("update public.households set owner_id = $1, timezone = 'Nope/Zone', name = 'x' where id = $2", [admin, hid])).rowCount);
      expect(n).toBe(0);
    }
    const h = (await db.admin.query('select owner_id, timezone, name from public.households where id=$1', [hid])).rows[0];
    expect(h).toEqual({ owner_id: owner, timezone: 'Europe/Madrid', name: 'Casa' });
  });
  it('nadie escribe su perfil directamente', async () => {
    const n = await db.asCommit(admin, async (q) => (await q("update public.profiles set timezone = 'Nope/Zone' where id = $1", [admin])).rowCount);
    expect(n).toBe(0);
  });
  it('un administrador caducado deja de ser administrador', async () => {
    expect(await db.as(admin, async (q) => (await q('select public.is_household_admin($1) a', [hid])).rows[0].a)).toBe(true);
    await db.admin.query("update public.household_members set expires_at = now() - interval '1 hour' where user_id = $1", [admin]);
    expect(await db.as(admin, async (q) => (await q('select public.is_household_admin($1) a', [hid])).rows[0].a)).toBe(false);
    await db.admin.query('update public.household_members set expires_at = null where user_id = $1', [admin]);
  });
  it('las funciones de disparador no se pueden invocar', async () => {
    const ok = (await db.admin.query("select has_function_privilege('authenticated', 'public.routine_done_notice()', 'execute') a, has_function_privilege('anon', 'public.handle_new_user()', 'execute') b")).rows[0];
    expect(ok).toEqual({ a: false, b: false });
  });
  it('tope de 60 archivos por hogar en el almacenamiento', async () => {
    await db.admin.query("insert into storage.objects (bucket_id, name) select 'documents', $1::text || '/' || gen_random_uuid() from generate_series(1, 59)", [hid]);
    const put = () => db.asCommit(owner, (q) => q("insert into storage.objects (bucket_id, name) values ('documents', $1::text || '/' || gen_random_uuid())", [hid]));
    await expect(put()).resolves.toBeTruthy();
    await expect(put()).rejects.toThrow(/row-level security/);
  });
});
