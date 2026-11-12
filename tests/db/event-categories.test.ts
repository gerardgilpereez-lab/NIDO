import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let owner: string, other: string, ha: string, hb: string, ev: string;

const mk = (u: string, name: string) => db.asCommit(u, async (q) => (await q('select public.create_household($1) as id', [name])).rows[0].id);

beforeAll(async () => {
  db = await startDb();
  [owner, other] = await Promise.all(['a', 'b'].map((n) => db.newUser(`${n}@x.es`, n)));
  ha = await mk(owner, 'A'); hb = await mk(other, 'B');
  ev = await db.asCommit(owner, async (q) =>
    (await q("select public.create_event($1,'x',null,null,now()+interval '1 day',now()+interval '2 day',false,'household',null,'{}'::uuid[],'{}'::uuid[]) as id", [ha])).rows[0].id);
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('tipos de evento propios', () => {
  let cat: string;
  it('se crea, se usa en un evento y no se repite el nombre', async () => {
    cat = await db.asCommit(owner, async (q) => (await q("select public.create_event_category($1,'Yoga','c3') as id", [ha])).rows[0].id);
    await db.asCommit(owner, (q) => q('select public.set_event_category($1,$2)', [ev, `c:${cat}`]));
    await expect(db.asCommit(owner, (q) => q("select public.create_event_category($1,'Yoga','c1')", [ha]))).rejects.toThrow(/duplicate category/);
  });
  it('otro hogar no lo ve ni lo usa ni lo borra', async () => {
    expect(await db.as(other, async (q) => (await q('select id from public.event_categories')).rows)).toHaveLength(0);
    await expect(db.asCommit(other, (q) => q('select public.delete_event_category($1)', [cat]))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(other, (q) => q("select public.create_event_category($1,'X','c1')", [ha]))).rejects.toThrow(/forbidden/);
  });
  it('un tipo ajeno o inexistente es inválido', async () => {
    await expect(db.asCommit(owner, (q) => q("select public.set_event_category($1,'c:00000000-0000-0000-0000-000000000000')", [ev]))).rejects.toThrow(/invalid category/);
    const foreign = await db.asCommit(other, async (q) => (await q("select public.create_event_category($1,'Z','c2') as id", [hb])).rows[0].id);
    await expect(db.asCommit(owner, (q) => q('select public.set_event_category($1,$2)', [ev, `c:${foreign}`]))).rejects.toThrow(/invalid category/);
  });
  it('ocultar tipos por defecto', async () => {
    await db.asCommit(owner, (q) => q("select public.set_hidden_categories($1, array['school'])", [ha]));
    expect(await db.as(owner, async (q) => (await q('select hidden_categories h from public.households where id=$1', [ha])).rows[0].h)).toEqual(['school']);
    await expect(db.asCommit(owner, (q) => q("select public.set_hidden_categories($1, array['other'])", [ha]))).rejects.toThrow(/invalid category/);
  });
  it('al borrar el tipo, los eventos pasan a "other"', async () => {
    await db.asCommit(owner, (q) => q('select public.delete_event_category($1)', [cat]));
    expect(await db.as(owner, async (q) => (await q('select category c from public.events where id=$1', [ev])).rows[0].c)).toBe('other');
  });
});
