import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let a: string, b: string;

beforeAll(async () => {
  db = await startDb();
  [a, b] = await Promise.all(['a', 'b'].map((n) => db.newUser(`${n}@x.es`, n)));
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('borrado de cuenta', () => {
  it('exige sesión', async () => {
    await expect(db.admin.query('select public.delete_my_account()')).rejects.toThrow(/forbidden/);
  });
  it('un propietario con más miembros debe traspasar antes', async () => {
    const h = await db.asCommit(a, async (q) => (await q("select public.create_household('H') as id")).rows[0].id);
    await db.admin.query("insert into public.household_members (household_id, user_id, role) values ($1,$2,'adult')", [h, b]);
    await expect(db.asCommit(a, (q) => q('select public.delete_my_account()'))).rejects.toThrow(/transfer_ownership/);
  });
  it('un miembro se va: queda anonimizado, sin acceso y sin avisos', async () => {
    await db.admin.query("insert into public.notifications (user_id, household_id, type) select $1, household_id, 'event.updated' from public.household_members where user_id=$1 limit 1", [b]);
    await db.asCommit(b, (q) => q('select public.delete_my_account()'));
    const p = await db.admin.query('select display_name from public.profiles where id=$1', [b]);
    expect(p.rows[0].display_name).toBe('Usuario eliminado');
    const m = await db.admin.query("select status from public.household_members where user_id=$1", [b]);
    expect(m.rows.every((r) => r.status === 'revoked')).toBe(true);
    expect((await db.admin.query('select count(*)::int n from public.notifications where user_id=$1', [b])).rows[0].n).toBe(0);
    const u = await db.admin.query('select email from auth.users where id=$1', [b]);
    expect(u.rows[0].email).toMatch(/eliminado\.invalid$/);
  });
  it('un propietario solo elimina su hogar', async () => {
    const c = await db.newUser('c@x.es', 'c');
    const h = await db.asCommit(c, async (q) => (await q("select public.create_household('Solo') as id")).rows[0].id);
    await db.asCommit(c, (q) => q('select public.delete_my_account()'));
    expect((await db.admin.query('select count(*)::int n from public.households where id=$1', [h])).rows[0].n).toBe(0);
  });
});
