import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string;
let owner: string, adult: string, teen: string, viewer: string, carer: string, stranger: string;

async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const mkList = (u: string, name = 'Súper') =>
  db.asCommit(u, async (q) => (await q('select public.create_shopping_list($1,$2) as id', [hid, name])).rows[0].id as string);
const add = (u: string, list: string, name = 'Leche', qty: string | null = '2') =>
  db.asCommit(u, async (q) => (await q('select public.add_shopping_item($1,$2,$3) as id', [list, name, qty])).rows[0].id as string);
const call = (u: string, sql: string, p: unknown[]) => db.asCommit(u, (q) => q(sql, p));
const rows = (u: string, sql: string, p: unknown[] = []) => db.as(u, async (q) => (await q(sql, p)).rows);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, teen, viewer, carer, stranger] = await Promise.all(['o', 'a', 't', 'v', 'c', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  await join(owner, adult, 'adult');
  await join(owner, teen, 'teen');
  await join(owner, viewer, 'viewer');
  await join(owner, carer, 'caregiver_guest', new Date(Date.now() + 7 * 864e5).toISOString());
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('listas de la compra', () => {
  it('adulto y adolescente crean listas y artículos; lector, cuidador y extraño no', async () => {
    const l = await mkList(adult);
    await add(teen, l);
    await expect(mkList(viewer)).rejects.toThrow(/forbidden/);
    await expect(mkList(carer)).rejects.toThrow(/forbidden/);
    await expect(mkList(stranger)).rejects.toThrow(/forbidden/);
    await expect(add(viewer, l)).rejects.toThrow(/forbidden/);
    await expect(add(stranger, l)).rejects.toThrow(/forbidden/);
  });
  it('el cliente no escribe directamente', async () => {
    await expect(db.as(adult, (q) => q("insert into public.shopping_lists (household_id,name) values ($1,'x')", [hid]))).rejects.toThrow(/row-level security/);
    await db.as(adult, async (q) => expect((await q("update public.shopping_items set name='h'")).rowCount).toBe(0));
  });
  it('lectura: miembros con permiso sí; cuidadores y extraños no', async () => {
    const l = await mkList(owner, 'Visible');
    expect((await rows(viewer, 'select id from public.shopping_lists where id=$1', [l])).length).toBe(1);
    expect((await rows(carer, 'select id from public.shopping_lists where id=$1', [l])).length).toBe(0);
    expect((await rows(stranger, 'select id from public.shopping_lists where id=$1', [l])).length).toBe(0);
  });
  it('validaciones de texto', async () => {
    const l = await mkList(adult);
    await expect(add(adult, l, '  ')).rejects.toThrow(/invalid text/);
    await expect(add(adult, l, 'x', 'y'.repeat(41))).rejects.toThrow(/invalid text/);
    await expect(mkList(adult, 'z'.repeat(81))).rejects.toThrow(/invalid text/);
  });
  it('marcar/desmarcar: quien tiene confirm; lector no; registra quién', async () => {
    const l = await mkList(adult);
    const i = await add(adult, l);
    await call(teen, 'select public.set_shopping_item_checked($1,true)', [i]);
    const r = (await rows(adult, 'select checked, checked_by from public.shopping_items where id=$1', [i]))[0];
    expect(r.checked).toBe(true); expect(r.checked_by).toBe(teen);
    await expect(call(viewer, 'select public.set_shopping_item_checked($1,false)', [i])).rejects.toThrow(/forbidden/);
    await call(adult, 'select public.set_shopping_item_checked($1,false)', [i]);
    expect((await rows(adult, 'select checked_by from public.shopping_items where id=$1', [i]))[0].checked_by).toBeNull();
  });
  it('borrar artículo: autor o quien edita; el lector no borra', async () => {
    const l = await mkList(adult);
    const mine = await add(teen, l, 'Mío');
    const other = await add(adult, l, 'Ajeno');
    await expect(call(viewer, 'select public.delete_shopping_item($1)', [other])).rejects.toThrow(/forbidden/);
    await call(teen, 'select public.delete_shopping_item($1)', [mine]);
    await call(adult, 'select public.delete_shopping_item($1)', [other]);
  });
  it('limpiar marcados y archivar; no se añade a una lista archivada', async () => {
    const l = await mkList(adult);
    const a = await add(adult, l, 'A'); await add(adult, l, 'B');
    await call(adult, 'select public.set_shopping_item_checked($1,true)', [a]);
    await expect(call(viewer, 'select public.clear_checked_items($1)', [l])).rejects.toThrow(/forbidden/);
    await call(adult, 'select public.clear_checked_items($1)', [l]);
    expect((await rows(adult, 'select name from public.shopping_items where list_id=$1', [l])).map((x) => x.name)).toEqual(['B']);
    await call(adult, 'select public.archive_shopping_list($1,true)', [l]);
    await expect(add(adult, l)).rejects.toThrow(/forbidden/);
    await expect(call(viewer, 'select public.archive_shopping_list($1,false)', [l])).rejects.toThrow(/forbidden/);
  });
});
