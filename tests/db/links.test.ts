import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let ownerA: string, ownerB: string, adultB: string, outsider: string;
let ha: string, hb: string, ev: string, evPriv: string, link: string;

const mk = (u: string, name: string) => db.asCommit(u, async (q) => (await q('select public.create_household($1) as id', [name])).rows[0].id);
const events = (u: string) => db.as(u, async (q) => (await q('select id from public.events')).rows.map((r: { id: string }) => r.id));
const create = (u: string, h: string, title: string, vis = 'household') => db.asCommit(u, async (q) =>
  (await q("select public.create_event($1,$2,null,null,now()+interval '1 day',now()+interval '2 day',false,$3,null,'{}'::uuid[],'{}'::uuid[]) as id", [h, title, vis])).rows[0].id);

beforeAll(async () => {
  db = await startDb();
  [ownerA, ownerB, adultB, outsider] = await Promise.all(['a', 'b', 'c', 'o'].map((n) => db.newUser(`${n}@x.es`, n)));
  ha = await mk(ownerA, 'A'); hb = await mk(ownerB, 'B'); await mk(outsider, 'C');
  const code = await db.asCommit(ownerB, async (q) => (await q('select public.create_invitation($1,$2::public.household_role,72,null) as c', [hb, 'adult'])).rows[0].c);
  await db.asCommit(adultB, (q) => q('select public.accept_invitation($1)', [code]));
  ev = await create(ownerA, ha, 'Cumple');
  evPriv = await create(ownerA, ha, 'Privado', 'private');
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('hogares enlazados', () => {
  it('sin enlace no se ve nada', async () => {
    expect(await events(ownerB)).toHaveLength(0);
  });
  it('solo un admin puede crear código y aceptar; no el propio hogar', async () => {
    await expect(db.asCommit(adultB, (q) => q('select public.create_link_code($1)', [hb]))).rejects.toThrow(/forbidden/);
    const code = await db.asCommit(ownerA, async (q) => (await q('select public.create_link_code($1) as c', [ha])).rows[0].c);
    expect((await db.asCommit(ownerA, (q) => q('select public.accept_link_code($1,$2)', [ha, code]))).rows[0].accept_link_code).toBeNull();
    await expect(db.asCommit(adultB, (q) => q('select public.accept_link_code($1,$2)', [hb, code]))).rejects.toThrow(/forbidden/);
    expect((await db.asCommit(ownerB, (q) => q('select public.accept_link_code($1,$2)', [hb, 'AAAA-BBBB-CCCC']))).rows[0].accept_link_code).toBeNull();
    link = await db.asCommit(ownerB, async (q) => (await q('select public.accept_link_code($1,$2) as id', [hb, code])).rows[0].id);
    expect((await db.asCommit(ownerB, (q) => q('select public.accept_link_code($1,$2)', [hb, code]))).rows[0].accept_link_code).toBeNull();
  });
  it('enlazado, por defecto no se comparte nada', async () => {
    expect(await events(ownerB)).toHaveLength(0);
  });
  it('un evento compartido lo ven los miembros del otro hogar; el privado nunca', async () => {
    await db.asCommit(ownerA, (q) => q('select public.set_event_shared($1,true)', [ev]));
    await expect(db.asCommit(ownerA, (q) => q('select public.set_event_shared($1,true)', [evPriv]))).rejects.toThrow(/forbidden/);
    expect(await events(ownerB)).toEqual([ev]);
    expect(await events(adultB)).toEqual([ev]);
    expect(await events(outsider)).toHaveLength(0);
  });
  it('el otro hogar no puede modificar ni compartir', async () => {
    await expect(db.asCommit(ownerB, (q) => q('select public.set_event_shared($1,false)', [ev]))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(ownerB, (q) => q("select public.update_event($1,'x',null,null,now(),now(),false)", [ev]))).rejects.toThrow(/forbidden/);
  });
  it('no se comparten salud, gastos ni miembros', async () => {
    for (const t of ['expenses', 'documents', 'audit_events', 'household_members']) {
      const r = await db.as(ownerB, async (q) => (await q(`select count(*)::int n from public.${t} where household_id=$1`, [ha])).rows[0].n);
      expect(r, t).toBe(0);
    }
  });
  it('pausar y romper cortan el acceso al instante, desde cualquiera de los lados', async () => {
    await db.asCommit(ownerB, (q) => q("select public.set_link_status($1,'paused')", [link]));
    expect(await events(ownerB)).toHaveLength(0);
    await db.asCommit(ownerA, (q) => q("select public.set_link_status($1,'active')", [link]));
    expect(await events(ownerB)).toEqual([ev]);
    await db.asCommit(ownerB, (q) => q("select public.set_link_status($1,'ended')", [link]));
    expect(await events(ownerB)).toHaveLength(0);
    await expect(db.asCommit(ownerA, (q) => q("select public.set_link_status($1,'active')", [link]))).rejects.toThrow(/forbidden/);
  });
  it('un tercero no puede tocar el enlace y queda auditado en ambos hogares', async () => {
    await expect(db.asCommit(outsider, (q) => q("select public.set_link_status($1,'ended')", [link]))).rejects.toThrow(/forbidden/);
    for (const h of [ha, hb]) {
      const a = await db.admin.query("select count(*)::int n from public.audit_events where household_id=$1 and action like 'link.%'", [h]);
      expect(a.rows[0].n).toBeGreaterThan(2);
    }
  });
});
