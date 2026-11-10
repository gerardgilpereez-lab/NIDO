import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string;
let owner: string, adult: string, adult2: string, teen: string, viewer: string, carer: string, stranger: string;

async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const mk = (u: string, o: Partial<{ amount: number; paidBy: string; users: string[]; cat: string; date: string; desc: string }> = {}) =>
  db.asCommit(u, async (q) => (await q('select public.create_expense($1,$2,$3,$4,$5,$6,$7::uuid[]) as id',
    [hid, o.desc ?? 'Súper', o.amount ?? 1000, o.cat ?? 'food', o.date ?? '2026-01-10', o.paidBy ?? u, o.users ?? [owner, adult, adult2]])).rows[0].id as string);
const rows = (u: string, sql: string, p: unknown[] = []) => db.as(u, async (q) => (await q(sql, p)).rows);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, adult2, teen, viewer, carer, stranger] = await Promise.all(['o', 'a', 'b', 't', 'v', 'c', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  await join(owner, adult, 'adult'); await join(owner, adult2, 'adult'); await join(owner, teen, 'teen');
  await join(owner, viewer, 'viewer');
  await join(owner, carer, 'caregiver_guest', new Date(Date.now() + 7 * 864e5).toISOString());
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('gastos', () => {
  it('adultos crean; adolescente, lector, cuidador y extraño no', async () => {
    await mk(adult);
    for (const u of [teen, viewer, carer, stranger]) await expect(mk(u, { paidBy: owner })).rejects.toThrow(/forbidden/);
  });
  it('reparto en céntimos exacto (suma = importe, sin perder el resto)', async () => {
    const id = await mk(owner, { amount: 1000 });
    const s = (await rows(owner, 'select share_cents from public.expense_shares where expense_id=$1 order by share_cents desc', [id])).map((r) => Number(r.share_cents));
    expect(s).toEqual([334, 333, 333]);
    const id2 = await mk(owner, { amount: 1, users: [owner, adult] });
    expect((await rows(owner, 'select sum(share_cents)::int as t from public.expense_shares where expense_id=$1', [id2]))[0].t).toBe(1);
  });
  it('visibilidad: adultos sí; adolescente, lector, cuidador y extraño no ven nada', async () => {
    const id = await mk(owner);
    expect((await rows(adult2, 'select id from public.expenses where id=$1', [id])).length).toBe(1);
    expect((await rows(adult2, 'select 1 from public.expense_shares where expense_id=$1', [id])).length).toBe(3);
    for (const u of [teen, viewer, carer, stranger]) {
      expect((await rows(u, 'select id from public.expenses where id=$1', [id])).length).toBe(0);
      expect((await rows(u, 'select 1 from public.expense_shares where expense_id=$1', [id])).length).toBe(0);
    }
  });
  it('el cliente no escribe directamente', async () => {
    await expect(db.as(adult, (q) => q("insert into public.expenses (household_id,description,amount_cents,spent_on,paid_by) values ($1,'x',1,now(),$2)", [hid, adult]))).rejects.toThrow(/row-level security/);
    await db.as(adult, async (q) => expect((await q('update public.expense_shares set share_cents=0')).rowCount).toBe(0));
  });
  it('validaciones: importe, categoría, participantes que no son adultos, fecha futura', async () => {
    await expect(mk(owner, { amount: 0 })).rejects.toThrow(/invalid amount/);
    await expect(mk(owner, { amount: -5 })).rejects.toThrow(/invalid amount/);
    await expect(mk(owner, { cat: 'x' })).rejects.toThrow(/invalid category/);
    await expect(mk(owner, { users: [teen] })).rejects.toThrow(/invalid participants/);
    await expect(mk(owner, { users: [carer, owner] })).rejects.toThrow(/invalid participants/);
    await expect(mk(owner, { users: [] })).rejects.toThrow(/invalid participants/);
    await expect(mk(owner, { paidBy: stranger })).rejects.toThrow(/invalid participants/);
    await expect(mk(owner, { date: '2099-01-01' })).rejects.toThrow(/invalid dates/);
    await expect(mk(owner, { desc: ' ' })).rejects.toThrow(/invalid text/);
  });
  it('participantes duplicados cuentan una vez', async () => {
    const id = await mk(owner, { amount: 900, users: [adult, adult, owner] });
    expect((await rows(owner, 'select count(*)::int as n from public.expense_shares where expense_id=$1', [id]))[0].n).toBe(2);
  });
  it('borrar: autor o quien edita; auditado; no se borra dos veces', async () => {
    const id = await mk(adult);
    await expect(db.asCommit(adult2, (q) => q('select public.delete_expense($1)', [id]))).resolves.toBeDefined(); // adult tiene edit
    await expect(db.asCommit(owner, (q) => q('select public.delete_expense($1)', [id]))).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(teen, (q) => q('select public.delete_expense($1)', [id]))).rejects.toThrow(/forbidden/);
    expect((await db.admin.query("select count(*)::int as n from public.audit_events where action='expense.deleted'")).rows[0].n).toBeGreaterThan(0);
  });
  it('pagos: solo entre adultos y uno de los dos es quien lo registra', async () => {
    const s = (u: string, from: string, to: string, a = 500) => db.asCommit(u, (q) => q('select public.create_settlement($1,$2,$3,$4)', [hid, from, to, a]));
    await s(adult, adult, owner);
    await s(owner, adult, owner);
    await expect(s(adult2, adult, owner)).rejects.toThrow(/invalid participants/);
    await expect(s(adult, adult, adult)).rejects.toThrow(/invalid participants/);
    await expect(s(adult, adult, teen)).rejects.toThrow(/invalid participants/);
    await expect(s(adult, adult, owner, 0)).rejects.toThrow(/invalid amount/);
    await expect(s(teen, teen, owner)).rejects.toThrow(/forbidden/);
    expect((await rows(teen, 'select id from public.settlements')).length).toBe(0);
    expect((await rows(adult2, 'select id from public.settlements')).length).toBeGreaterThan(0);
  });
});

describe('editar gastos', () => {
  const upd = (u: string, id: string, o: Partial<{ amount: number; paidBy: string; users: string[]; desc: string; date: string; cat: string }> = {}) =>
    db.asCommit(u, (q) => q('select public.update_expense($1,$2,$3,$4,$5,$6,$7::uuid[])',
      [id, o.desc ?? 'Editado', o.amount ?? 2000, o.cat ?? 'home', o.date ?? '2026-02-01', o.paidBy ?? u, o.users ?? [owner, adult]]));

  it('el autor edita y el reparto se recalcula exacto; queda auditado', async () => {
    const id = await mk(adult, { amount: 1000 });
    await upd(adult, id, { amount: 1001, users: [owner, adult] });
    const e = (await rows(owner, 'select description, amount_cents, category from public.expenses where id=$1', [id]))[0];
    expect(e.description).toBe('Editado'); expect(Number(e.amount_cents)).toBe(1001); expect(e.category).toBe('home');
    const s = (await rows(owner, 'select share_cents from public.expense_shares where expense_id=$1 order by share_cents desc', [id])).map((r) => Number(r.share_cents));
    expect(s).toEqual([501, 500]);
    expect((await db.admin.query("select count(*)::int n from public.audit_events where action='expense.updated'")).rows[0].n).toBeGreaterThan(0);
  });
  it('otro adulto (con permiso de editar) puede; adolescente, lector, cuidador y extraño no', async () => {
    const id = await mk(adult);
    await expect(upd(adult2, id)).resolves.toBeDefined();
    for (const u of [teen, viewer, carer, stranger]) await expect(upd(u, id)).rejects.toThrow(/forbidden/);
  });
  it('valida importe, participantes y no edita gastos borrados', async () => {
    const id = await mk(owner);
    await expect(upd(owner, id, { amount: 0 })).rejects.toThrow(/invalid amount/);
    await expect(upd(owner, id, { users: [] })).rejects.toThrow(/invalid participants/);
    await expect(upd(owner, id, { users: [owner, teen] })).rejects.toThrow(/invalid participants/);
    await expect(upd(owner, id, { paidBy: carer })).rejects.toThrow(/invalid participants/);
    await db.asCommit(owner, (q) => q('select public.delete_expense($1)', [id]));
    await expect(upd(owner, id)).rejects.toThrow(/forbidden/);
  });
});
