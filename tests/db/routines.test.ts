import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let owner: string, adult: string, hid: string;

beforeAll(async () => {
  db = await startDb();
  [owner, adult] = await Promise.all(['o', 'a'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'adult'::public.household_role,72,null) as c", [hid])).rows[0].c);
  await db.asCommit(adult, (q) => q('select public.accept_invitation($1)', [code]));
}, 120_000);
afterAll(async () => { await db?.stop(); });

const mk = (days: number[], freq = 'ongoing', backup: string | null = null) =>
  db.asCommit(owner, async (q) => (await q("select public.create_routine($1,'Polvo',null,$2,$3,$4::int[],$5,null) as id", [hid, owner, backup, days, freq])).rows[0].id as string);
const row = async (id: string) => (await db.admin.query('select * from public.tasks where id=$1', [id])).rows[0];

describe('rutinas dentro de tareas', () => {
  it('con días de la semana crea una tarea recurrente que vence en un día listado', async () => {
    const id = await mk([7], 'ongoing', adult);
    const t = await row(id);
    expect(t.routine).toBe(true); expect(t.status).toBe('accepted'); expect(t.backup_id).toBe(adult);
    expect(t.weekdays).toEqual([7]); expect(t.series_id).toBe(id);
    const dow = (await db.admin.query("select extract(isodow from $1::timestamptz at time zone 'Europe/Madrid')::int d", [t.due_at])).rows[0].d;
    expect(dow).toBe(7);
  });
  it('continua sin días ni frecuencia no tiene vencimiento', async () => {
    const t = await row(await mk([]));
    expect(t.due_at).toBeNull(); expect(t.recurrence).toBeNull();
  });
  it('al completarla se crea la siguiente en el siguiente día listado, de la misma serie', async () => {
    const id = await mk([1, 4]);
    await db.admin.query('update public.tasks set due_at = now() where id=$1', [id]);
    await db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [id]));
    const next = (await db.admin.query('select * from public.tasks where series_id=$1 and status <> $2', [id, 'done'])).rows;
    expect(next).toHaveLength(1);
    const dow = (await db.admin.query("select extract(isodow from $1::timestamptz at time zone 'Europe/Madrid')::int d", [next[0].due_at])).rows[0].d;
    expect([1, 4]).toContain(dow);
    expect(new Date(next[0].due_at).getTime()).toBeGreaterThan(Date.now());
    const hist = await db.as(owner, async (q) => (await q('select * from public.routine_history($1)', [id])).rows);
    expect(hist).toHaveLength(1); expect(hist[0].completed_by).toBe(owner);
  });
  it('el suplente puede completarla', async () => {
    const id = await mk([2], 'ongoing', adult);
    await db.admin.query('update public.tasks set due_at = now() where id=$1', [id]);
    await expect(db.asCommit(adult, (q) => q("select public.set_task_status($1,'done')", [id]))).resolves.toBeTruthy();
  });
  it('se puede editar y archivar; valida días y miembros', async () => {
    const id = await mk([3]);
    await db.asCommit(owner, (q) => q('select public.update_routine($1,$2,$3,$4::int[],null,false)', [id, owner, adult, [5, 6]]));
    const t = await row(id);
    expect(t.weekdays).toEqual([5, 6]); expect(t.backup_id).toBe(adult);
    await expect(db.asCommit(owner, (q) => q('select public.update_routine($1,$2,null,$3::int[],null,false)', [id, owner, [9]]))).rejects.toThrow(/invalid/);
    await db.asCommit(owner, (q) => q('select public.update_routine($1,$2,null,$3::int[],null,true)', [id, owner, [5]]));
    expect((await row(id)).status).toBe('cancelled');
  });
  it('se puede marcar antes de tiempo dentro de su ventana, y el doble clic no adelanta la siguiente', async () => {
    const id = await mk([], 'weekly');
    const far = await mk([], 'weekly');
    await db.admin.query("update public.tasks set due_at = now() + interval '20 days' where id=$1", [far]);
    await expect(db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [far]))).rejects.toThrow(/not due yet/);
    await db.admin.query("update public.tasks set due_at = now() + interval '1 day' where id=$1", [id]);
    await db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [id]));
    const next = (await db.admin.query("select id from public.tasks where series_id=$1 and status='accepted'", [id])).rows[0].id;
    await expect(db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [next]))).rejects.toThrow(/not due yet/);
  });
  it('solo domingos: se puede hacer cualquier día de la semana y la siguiente queda bloqueada', async () => {
    const id = await mk([7]);
    await db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [id]));
    const next = (await db.admin.query("select id from public.tasks where series_id=$1 and status='accepted'", [id])).rows[0].id;
    await db.admin.query("update public.tasks set completed_at = now() - interval '1 hour' where id=$1", [id]);
    await expect(db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [next]))).rejects.toThrow(/not due yet/);
    const w = (await db.admin.query("select public.routine_early_days(null, '{1,4}', date '2026-11-12') a, public.routine_early_days(null, '{7}', date '2026-11-15') b, public.routine_early_days(null, '{1,2,3,4,5,6,7}', date '2026-11-12') c")).rows[0];
    expect(w).toEqual({ a: 2, b: 6, c: 0 });
  });
  it('deshacer la última vez reabre la anterior y anula la siguiente', async () => {
    const id = await mk([], 'daily');
    await db.admin.query('update public.tasks set due_at = now() where id=$1', [id]);
    await db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [id]));
    const next = (await db.admin.query("select id from public.tasks where series_id=$1 and status='accepted'", [id])).rows[0].id;
    await db.asCommit(owner, (q) => q('select public.undo_routine_done($1)', [next]));
    expect((await row(id)).status).toBe('accepted');
    expect((await row(next)).status).toBe('cancelled');
    await expect(db.asCommit(owner, (q) => q('select public.undo_routine_done($1)', [id]))).rejects.toThrow(/forbidden/);
  });
  it('avisa al responsable si otra persona marca su rutina', async () => {
    const id = await mk([], 'daily', adult);
    await db.admin.query('update public.tasks set due_at = now() where id=$1', [id]);
    await db.asCommit(adult, (q) => q("select public.set_task_status($1,'done')", [id]));
    const n = (await db.admin.query("select count(*)::int c from public.notifications where user_id=$1 and type='routine.done' and ref_id=$2", [owner, id])).rows[0].c;
    expect(n).toBe(1);
    const id2 = await mk([], 'daily');
    await db.admin.query('update public.tasks set due_at = now() where id=$1', [id2]);
    await db.asCommit(owner, (q) => q("select public.set_task_status($1,'done')", [id2]));
    expect((await db.admin.query("select count(*)::int c from public.notifications where type='routine.done' and ref_id=$1", [id2])).rows[0].c).toBe(0);
  });
  it('avisa a las 8:00 del día que vence', async () => {
    const id = await mk([1]);
    await db.admin.query("update public.tasks set due_at = now() where id=$1", [id]);
    // con la hora local de Madrid ya pasadas las 8:00 el aviso se envía; antes de las 8:00 no.
    const before = (await db.admin.query("select (now() at time zone 'Europe/Madrid')::time >= time '08:00' ok")).rows[0].ok;
    const n = (await db.admin.query('select public.remind_routines() n')).rows[0].n;
    expect(n > 0).toBe(before);
  });
});
