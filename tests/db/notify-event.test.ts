import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let owner: string, adult: string, stranger: string, hid: string, ev: string, evPriv: string;
const count = (u: string) => db.admin.query("select count(*)::int n from public.notifications where user_id=$1 and type='event.created'", [u]).then((r) => r.rows[0].n);
const create = (vis: string) => db.asCommit(owner, async (q) =>
  (await q("select public.create_event($1,'Cena',null,null,now()+interval '1 day',now()+interval '2 day',false,$2,null,'{}'::uuid[],'{}'::uuid[]) as id", [hid, vis])).rows[0].id);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, stranger] = await Promise.all(['o', 'a', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'adult'::public.household_role,72,null) as c", [hid])).rows[0].c);
  await db.asCommit(adult, (q) => q('select public.accept_invitation($1)', [code]));
  ev = await create('household'); evPriv = await create('private');
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('avisar al hogar de un evento', () => {
  it('crear un evento no avisa por sí solo', async () => { expect(await count(adult)).toBe(0); });
  it('solo quien lo creó puede avisar, y no desde fuera', async () => {
    await expect(db.asCommit(adult, (q) => q('select public.notify_event($1)', [ev]))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(stranger, (q) => q('select public.notify_event($1)', [ev]))).rejects.toThrow(/forbidden/);
  });
  it('los eventos privados no se pueden avisar', async () => {
    await expect(db.asCommit(owner, (q) => q('select public.notify_event($1)', [evPriv]))).rejects.toThrow(/forbidden/);
  });
  it('avisa al resto del hogar una sola vez, sin avisar a quien lo creó ni a extraños', async () => {
    await db.asCommit(owner, (q) => q('select public.notify_event($1)', [ev]));
    await db.asCommit(owner, (q) => q('select public.notify_event($1)', [ev]));
    expect(await count(adult)).toBe(1);
    expect(await count(owner)).toBe(0);
    expect(await count(stranger)).toBe(0);
  });
});
