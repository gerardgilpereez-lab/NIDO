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
const item = (u: string, scope: string, kind: string, name: string, cents: number, ownerId: string | null = null, id: string | null = null) =>
  db.asCommit(u, async (q) => (await q('select public.save_budget_item($1,$2,$3,$4,$5,$6,$7) as id', [hid, id, scope, kind, name, cents, ownerId])).rows[0].id as string);
const plan = (u: string, scope: string, method = 'classic', p = [50, 30, 10, 10], months = 3, saved = 0, daily = 0) =>
  db.asCommit(u, (q) => q('select public.save_budget_plan($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [hid, scope, method, ...p, months, saved, daily]));
const rows = (u: string, sql: string) => db.as(u, async (q) => (await q(sql)).rows);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, viewer, carer, stranger] = await Promise.all(['o', 'a', 'v', 'c', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  await join(adult, 'adult'); await join(viewer, 'viewer');
  await join(carer, 'caregiver_guest', new Date(Date.now() + 7 * 864e5).toISOString());
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('economía simple', () => {
  it('lo personal solo lo ve su dueño, ni siquiera otro adulto del hogar', async () => {
    await item(owner, 'personal', 'income', 'Sueldo', 150000);
    await item(owner, 'personal', 'fixed', 'Coche', 18000);
    expect((await rows(owner, "select 1 from public.budget_items where scope='personal'")).length).toBe(2);
    for (const u of [adult, viewer, carer, stranger]) expect((await rows(u, "select 1 from public.budget_items where scope='personal'")).length).toBe(0);
  });
  it('lo del hogar lo ven los adultos y lo editan quienes pueden crear gastos', async () => {
    await item(owner, 'household', 'income', 'Aportación', 70000, owner);
    await item(adult, 'household', 'income', 'Aportación', 70000, adult);
    await item(adult, 'household', 'fixed', 'Alquiler', 71300);
    expect((await rows(owner, "select 1 from public.budget_items where scope='household'")).length).toBe(3);
    expect((await rows(adult, "select 1 from public.budget_items where scope='household'")).length).toBe(3);
    for (const u of [viewer, carer, stranger]) {
      expect((await rows(u, "select 1 from public.budget_items where scope='household'")).length).toBe(0);
      await expect(item(u, 'household', 'fixed', 'x', 100)).rejects.toThrow(/forbidden/);
    }
  });
  it('no se puede editar ni borrar lo personal de otro, ni escribir directo', async () => {
    const id = await item(owner, 'personal', 'fixed', 'Gym', 3000);
    await expect(item(adult, 'personal', 'fixed', 'Gym', 1, null, id)).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(adult, (q) => q('select public.delete_budget_item($1)', [id]))).rejects.toThrow(/forbidden/);
    await item(owner, 'personal', 'fixed', 'Gym', 3500, null, id);
    await db.asCommit(owner, (q) => q('select public.delete_budget_item($1)', [id]));
    await expect(db.as(adult, (q) => q("insert into public.budget_items (household_id, scope, kind, owner_id, name, amount_cents) values ($1,'household','fixed',null,'x',1)", [hid]))).rejects.toThrow(/row-level security|permission denied/);
  });
  it('valida importes, nombres y aportantes', async () => {
    await expect(item(owner, 'personal', 'fixed', 'x', 0)).rejects.toThrow(/invalid/);
    await expect(item(owner, 'personal', 'fixed', '  ', 100)).rejects.toThrow(/invalid/);
    await expect(item(owner, 'household', 'income', 'Aportación', 100, stranger)).rejects.toThrow(/invalid/);
  });
  it('planes: personal por usuario, del hogar compartido; el manual debe sumar 100', async () => {
    await plan(owner, 'personal', 'custom', [50, 30, 10, 10], 3, 100000, 30000);
    await plan(adult, 'household', 'manual', [60, 20, 10, 10]);
    expect(Number((await rows(owner, "select cushion_saved_cents from public.budget_plans where scope='personal'"))[0].cushion_saved_cents)).toBe(100000);
    expect((await rows(adult, "select 1 from public.budget_plans where scope='personal'")).length).toBe(0);
    expect((await rows(owner, "select 1 from public.budget_plans where scope='household'")).length).toBe(1);
    await expect(plan(owner, 'personal', 'manual', [50, 30, 10, 20])).rejects.toThrow(/invalid/);
    await expect(plan(viewer, 'personal')).rejects.toThrow(/forbidden/);
  });
});
