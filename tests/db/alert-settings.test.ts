import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string;
let owner: string, adult: string, viewer: string, carer: string, stranger: string;

async function join(who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(owner, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const save = (u: string, b: number | null, d = true, c: number | null = 30, p: number | null = 80) =>
  db.asCommit(u, (q) => q('select public.set_alert_settings($1,$2,$3,$4,$5)', [hid, b, d, c, p]));
const read = (u: string) => db.as(u, async (q) => (await q('select * from public.expense_alert_settings where household_id=$1', [hid])).rows);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, viewer, carer, stranger] = await Promise.all(['o', 'a', 'v', 'c', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  await join(adult, 'adult'); await join(viewer, 'viewer');
  await join(carer, 'caregiver_guest', new Date(Date.now() + 7 * 864e5).toISOString());
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('alertas de economía', () => {
  it('un adulto guarda y actualiza la configuración', async () => {
    await save(adult, 200000);
    await save(owner, 250000, false, 50, 90);
    const r = (await read(owner))[0];
    expect(Number(r.monthly_budget_cents)).toBe(250000);
    expect(r.alert_deficit).toBe(false);
    expect(r.alert_category_pct).toBe(50);
  });
  it('lector, cuidador y extraño no escriben ni leen', async () => {
    for (const u of [viewer, carer, stranger]) {
      await expect(save(u, 1000)).rejects.toThrow(/forbidden/);
      expect((await read(u)).length).toBe(0);
    }
  });
  it('rechaza valores fuera de rango y el cliente no escribe directo', async () => {
    await expect(save(owner, 0)).rejects.toThrow(/invalid/);
    await expect(save(owner, 1000, true, 2, 80)).rejects.toThrow(/invalid/);
    await expect(save(owner, 1000, true, 30, 150)).rejects.toThrow(/invalid/);
    await expect(db.as(adult, (q) => q('insert into public.expense_alert_settings (household_id) values ($1)', [hid]))).rejects.toThrow(/row-level security|permission denied/);
  });
});
