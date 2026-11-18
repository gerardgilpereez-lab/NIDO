import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let ownerA: string, ownerB: string, adultB: string, teenB: string, outsider: string;
let ha: string, hb: string, hc: string, ev: string, evPriv: string, link: string;
const mk = (u: string, name: string) => db.asCommit(u, async (q) => (await q('select public.create_household($1) as id', [name])).rows[0].id);
const create = (u: string, h: string, title: string, vis = 'household') => db.asCommit(u, async (q) =>
  (await q("select public.create_event($1,$2,null,null,now()+interval '1 day',now()+interval '2 day',false,$3,null,'{}'::uuid[],'{}'::uuid[]) as id", [h, title, vis])).rows[0].id);
const join = async (owner: string, h: string, u: string, role: string) => {
  const code = await db.asCommit(owner, async (q) => (await q('select public.create_invitation($1,$2::public.household_role,72,null) as c', [h, role])).rows[0].c);
  await db.asCommit(u, (q) => q('select public.accept_invitation($1)', [code]));
};

beforeAll(async () => {
  db = await startDb();
  [ownerA, ownerB, adultB, teenB, outsider] = await Promise.all(['a', 'b', 'c', 't', 'o'].map((n) => db.newUser(`${n}@x.es`, n)));
  ha = await mk(ownerA, 'Casa A'); hb = await mk(ownerB, 'Casa B'); hc = await mk(outsider, 'Casa C');
  await join(ownerB, hb, adultB, 'adult'); await join(ownerB, hb, teenB, 'viewer');
  ev = await create(ownerA, ha, 'Cumple');
  evPriv = await create(ownerA, ha, 'Privado', 'private');
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('categorías de evento', () => {
  it('se cambian con permiso y solo con valores válidos', async () => {
    await db.asCommit(ownerA, (q) => q("select public.set_event_category($1,'party')", [ev]));
    expect((await db.admin.query('select category from public.events where id=$1', [ev])).rows[0].category).toBe('party');
    await expect(db.asCommit(ownerA, (q) => q("select public.set_event_category($1,'rojo')", [ev]))).rejects.toThrow();
    await expect(db.asCommit(outsider, (q) => q("select public.set_event_category($1,'work')", [ev]))).rejects.toThrow(/forbidden/);
    expect((await db.admin.query("select category from public.events where id=$1", [evPriv])).rows[0].category).toBe('other');
  });
});

describe('invitar a hogares enlazados', () => {
  it('sin enlace ni compartir no hay invitaciones ni respuestas', async () => {
    await expect(db.asCommit(ownerB, (q) => q('select public.respond_linked_event($1,$2,$3,2)', [ev, hb, 'accepted']))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(ownerA, (q) => q('select public.invite_linked_event($1)', [ev]))).rejects.toThrow(/forbidden/);
  });
  it('compartido y enlazado: se avisa a los adultos del otro hogar, una sola vez', async () => {
    const code = await db.asCommit(ownerA, async (q) => (await q('select public.create_link_code($1) as c', [ha])).rows[0].c);
    link = await db.asCommit(ownerB, async (q) => (await q('select public.accept_link_code($1,$2) as id', [hb, code])).rows[0].id);
    await db.asCommit(ownerA, (q) => q('select public.set_event_shared($1,true)', [ev]));
    const n = await db.asCommit(ownerA, async (q) => (await q('select public.invite_linked_event($1) as n', [ev])).rows[0].n);
    expect(n).toBe(2); // ownerB y adultB; el visor no
    const again = await db.asCommit(ownerA, async (q) => (await q('select public.invite_linked_event($1) as n', [ev])).rows[0].n);
    expect(again).toBe(0);
    await expect(db.asCommit(ownerB, (q) => q('select public.invite_linked_event($1)', [ev]))).rejects.toThrow(/forbidden/);
  });
  it('el otro hogar ve el evento, responde y el anfitrión lo ve y recibe aviso', async () => {
    const list = await db.as(adultB, async (q) => (await q('select * from public.linked_events($1)', [hb])).rows);
    expect(list.map((r: { title: string }) => r.title)).toEqual(['Cumple']);
    expect(list[0].host_name).toBe('Casa A');
    await db.asCommit(adultB, (q) => q('select public.respond_linked_event($1,$2,$3,3)', [ev, hb, 'accepted']));
    const resp = await db.as(ownerA, async (q) => (await q('select * from public.event_responses($1)', [ev])).rows);
    expect(resp).toEqual([{ household_name: 'Casa B', response: 'accepted', guests: 3 }]);
    expect((await db.admin.query("select count(*)::int n from public.notifications where type='event.rsvp' and user_id=$1", [ownerA])).rows[0].n).toBe(1);
    await db.asCommit(adultB, (q) => q('select public.respond_linked_event($1,$2,$3,0)', [ev, hb, 'declined']));
    expect((await db.as(ownerA, async (q) => (await q('select * from public.event_responses($1)', [ev])).rows))[0]).toMatchObject({ response: 'declined', guests: 0 });
  });
  it('un visor, un tercero y un evento privado quedan fuera', async () => {
    await expect(db.asCommit(teenB, (q) => q('select public.respond_linked_event($1,$2,$3,1)', [ev, hb, 'accepted']))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(outsider, (q) => q('select public.respond_linked_event($1,$2,$3,1)', [ev, hc, 'accepted']))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(ownerB, (q) => q('select public.respond_linked_event($1,$2,$3,1)', [evPriv, hb, 'accepted']))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(outsider, (q) => q('select * from public.event_responses($1)', [ev]))).rejects.toThrow(/forbidden/);
    expect((await db.as(outsider, async (q) => (await q('select * from public.linked_events($1)', [hc])).rows))).toHaveLength(0);
  });
  it('si se rompe el enlace, ya no se puede responder ni ver', async () => {
    await db.asCommit(ownerB, (q) => q("select public.set_link_status($1,'ended')", [link]));
    await expect(db.asCommit(ownerB, (q) => q('select public.respond_linked_event($1,$2,$3,1)', [ev, hb, 'accepted']))).rejects.toThrow(/forbidden/);
    expect((await db.as(ownerB, async (q) => (await q('select * from public.linked_events($1)', [hb])).rows))).toHaveLength(0);
  });
});
