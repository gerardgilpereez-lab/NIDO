import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string;
let owner: string, adult: string, teen: string, stranger: string;

async function join(by: string, who: string, role: string) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, null) as c', [hid, role])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const mk = (u: string, scope = 'shared') => db.asCommit(u, async (q) => (await q(
  "select public.create_expense($1,'Alquiler',140000,'rent','2026-11-01',$2,$3::uuid[],$4) as id", [hid, u, [owner, adult], scope],
)).rows[0].id as string);
const rows = (u: string, sql: string, p: unknown[] = []) => db.as(u, async (q) => (await q(sql, p)).rows);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, teen, stranger] = await Promise.all(['o', 'a', 't', 's'].map((n) => db.newUser(`${n}@pot.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  await join(owner, adult, 'adult'); await join(owner, teen, 'teen');
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('cuenta común', () => {
  it('un gasto del hogar se puede marcar como pagado desde la cuenta común; uno personal no', async () => {
    const shared = await mk(owner);
    await db.asCommit(owner, (q) => q("select public.set_expense_paid_from($1, 'pot')", [shared]));
    expect((await rows(owner, 'select paid_from from public.expenses where id=$1', [shared]))[0].paid_from).toBe('pot');
    const personal = await mk(owner, 'personal');
    await expect(db.asCommit(owner, (q) => q("select public.set_expense_paid_from($1, 'pot')", [personal]))).rejects.toThrow(/invalid input/);
  });

  it('cada adulto fija su aportación; la de otro solo con permiso de edición', async () => {
    await db.asCommit(adult, (q) => q('select public.set_pot_plan($1,$2,70000,$3)', [hid, adult, '2026-11-18']));
    const plan = await rows(owner, 'select monthly_cents, starts_on::text as s from public.pot_plans where member_id=$1', [adult]);
    expect(Number(plan[0].monthly_cents)).toBe(70000);
    expect(plan[0].s).toBe('2026-11-01');
    await db.asCommit(owner, (q) => q('select public.set_pot_plan($1,$2,70000,$3)', [hid, adult, '2026-11-01']));
    await expect(db.asCommit(teen, (q) => q('select public.set_pot_plan($1,$2,1000,$3)', [hid, teen, '2026-11-01']))).rejects.toThrow(/forbidden/);
  });

  it('movimientos: extra y no hecha; un extraño no puede ni verlos', async () => {
    const id = await db.asCommit(owner, async (q) => (await q("select public.add_pot_movement($1,$2,5000,'extra','2026-11-10','Regalo') as id", [hid, owner])).rows[0].id);
    await expect(db.asCommit(owner, (q) => q("select public.add_pot_movement($1,$2,0,'extra','2026-11-10')", [hid, owner]))).rejects.toThrow(/invalid amount/);
    await expect(db.asCommit(stranger, (q) => q("select public.add_pot_movement($1,$2,100,'extra','2026-11-10')", [hid, stranger]))).rejects.toThrow(/forbidden/);
    expect(await rows(stranger, 'select * from public.pot_movements')).toEqual([]);
    expect(await rows(stranger, 'select * from public.pot_plans')).toEqual([]);
    await db.asCommit(owner, (q) => q('select public.delete_pot_movement($1)', [id]));
    expect(await rows(owner, 'select * from public.pot_movements where id=$1', [id])).toEqual([]);
  });
});
