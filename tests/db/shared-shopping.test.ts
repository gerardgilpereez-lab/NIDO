import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let a: string, b: string, c: string, ha: string, hb: string, list: string, link: string;
const lists = (u: string) => db.as(u, async (q) => (await q('select id from public.shopping_lists')).rows.map((r: { id: string }) => r.id));
const items = (u: string) => db.as(u, async (q) => (await q('select count(*)::int n from public.shopping_items')).rows[0].n);

beforeAll(async () => {
  db = await startDb();
  [a, b, c] = await Promise.all(['a', 'b', 'c'].map((n) => db.newUser(`${n}@x.es`, n)));
  ha = await db.asCommit(a, async (q) => (await q("select public.create_household('A') as id")).rows[0].id);
  hb = await db.asCommit(b, async (q) => (await q("select public.create_household('B') as id")).rows[0].id);
  await db.asCommit(c, (q) => q("select public.create_household('C')"));
  list = (await db.admin.query("insert into public.shopping_lists (household_id,name,created_by) values ($1,'Super',$2) returning id", [ha, a])).rows[0].id;
  await db.admin.query("insert into public.shopping_items (list_id,household_id,name) values ($1,$2,'Leche')", [list, ha]);
  const code = await db.asCommit(a, async (q) => (await q('select public.create_link_code($1) as c', [ha])).rows[0].c);
  link = await db.asCommit(b, async (q) => (await q('select public.accept_link_code($1,$2) as id', [hb, code])).rows[0].id);
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('compra compartida con hogares enlazados', () => {
  it('por defecto el otro hogar no ve nada', async () => {
    expect(await lists(b)).toHaveLength(0); expect(await items(b)).toBe(0);
  });
  it('solo quien puede editar la compra comparte', async () => {
    await expect(db.asCommit(b, (q) => q('select public.set_list_shared($1,true)', [list]))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(c, (q) => q('select public.set_list_shared($1,true)', [list]))).rejects.toThrow(/forbidden/);
  });
  it('compartida: la ve el hogar enlazado (y sus artículos), no un tercero', async () => {
    await db.asCommit(a, (q) => q('select public.set_list_shared($1,true)', [list]));
    expect(await lists(b)).toEqual([list]); expect(await items(b)).toBe(1);
    expect(await lists(c)).toHaveLength(0); expect(await items(c)).toBe(0);
  });
  it('el otro hogar no puede modificarla', async () => {
    await expect(db.asCommit(b, (q) => q("select public.add_shopping_item($1,'Pan',null)", [list]))).rejects.toThrow();
  });
  it('pausar o romper el enlace corta el acceso', async () => {
    await db.asCommit(b, (q) => q("select public.set_link_status($1,'paused')", [link]));
    expect(await lists(b)).toHaveLength(0); expect(await items(b)).toBe(0);
  });
});
