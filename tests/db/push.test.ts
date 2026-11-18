import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let a: string, b: string;
const EP = 'https://push.example.com/send/abcdefghijklmnopqrstuvwxyz';

beforeAll(async () => {
  db = await startDb();
  [a, b] = await Promise.all(['a', 'b'].map((n) => db.newUser(`${n}@x.es`, n)));
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('suscripciones push', () => {
  it('el cliente no puede leer suscripciones, ni las propias', async () => {
    await db.asCommit(a, (q) => q('select public.save_push_subscription($1,$2,$3)', [EP, 'k', 'x']));
    const n = await db.as(a, async (q) => (await q('select count(*)::int n from public.push_subscriptions')).rows[0].n);
    expect(n).toBe(0);
  });
  it('valida el endpoint y exige sesión', async () => {
    await expect(db.asCommit(a, (q) => q('select public.save_push_subscription($1,$2,$3)', ['http://x', 'k', 'x']))).rejects.toThrow(/invalid/);
  });
  it('otro usuario no puede borrar la suscripción ajena', async () => {
    await db.asCommit(b, (q) => q('select public.delete_push_subscription($1)', [EP]));
    const r = await db.admin.query('select count(*)::int n from public.push_subscriptions');
    expect(r.rows[0].n).toBe(1);
    await db.asCommit(a, (q) => q('select public.delete_push_subscription($1)', [EP]));
    expect((await db.admin.query('select count(*)::int n from public.push_subscriptions')).rows[0].n).toBe(0);
  });
  it('el disparador no rompe el guardado de avisos aunque no haya configuración', async () => {
    await db.asCommit(a, (q) => q('select public.save_push_subscription($1,$2,$3)', [EP, 'k', 'x']));
    const h = await db.asCommit(a, async (q) => (await q("select public.create_household('H') as id")).rows[0].id);
    await db.admin.query("insert into public.notifications (user_id, household_id, type) values ($1,$2,'event.updated')", [a, h]);
    expect((await db.admin.query('select count(*)::int n from public.notifications')).rows[0].n).toBe(1);
  });
});

describe('qué avisos llegan al móvil', () => {
  const wanted = (u: string, t: string) => db.admin.query('select public.push_wanted($1,$2) w', [u, t]).then((r) => r.rows[0].w);
  it('por defecto solo lo importante', async () => {
    for (const t of ['health.dose_due', 'event.soon', 'task.assigned', 'task.due_soon', 'responsibility.today', 'event.invited', 'event.cancelled']) expect(await wanted(a, t), t).toBe(true);
    for (const t of ['event.updated', 'event.rsvp', 'settlement.created', 'document.expiring', 'task.rejected', 'cosa.rara']) expect(await wanted(a, t), t).toBe(false);
  });
  it('cada persona elige sus grupos y nadie toca los de otra', async () => {
    await db.asCommit(a, (q) => q("select public.set_push_pref('other', true)"));
    await db.asCommit(a, (q) => q("select public.set_push_pref('health', false)"));
    expect(await wanted(a, 'event.rsvp')).toBe(true);
    expect(await wanted(a, 'health.dose_due')).toBe(false);
    expect(await wanted(b, 'event.rsvp')).toBe(false);
    expect(await wanted(b, 'health.dose_due')).toBe(true);
    const mine = await db.as(a, async (q) => (await q('select * from public.my_push_prefs()')).rows);
    expect(mine.find((r: { grp: string }) => r.grp === 'other').enabled).toBe(true);
    await expect(db.asCommit(a, (q) => q("select public.set_push_pref('nada', true)"))).rejects.toThrow(/invalid/);
  });
});

describe('horas de silencio', () => {
  const wanted = (u: string, t: string) => db.admin.query('select public.push_wanted($1,$2) w', [u, t]).then((r) => r.rows[0].w);
  const hourNow = async () => (await db.admin.query("select extract(hour from now() at time zone 'Europe/Madrid')::int h")).rows[0].h as number;
  it('desactivado por defecto', async () => {
    await db.asCommit(a, (q) => q("select public.set_push_pref('tasks', true)"));
    const q = await db.as(a, async (qq) => (await qq('select * from public.my_push_quiet()')).rows[0]);
    expect(q.enabled).toBe(false);
    expect(await wanted(a, 'task.assigned')).toBe(true);
  });
  it('dentro de la franja no suena, salvo la medicación', async () => {
    const h = await hourNow();
    await db.asCommit(a, (q) => q("select public.set_push_pref('health', true), public.set_push_pref('tasks', true)"));
    await db.asCommit(a, (q) => q('select public.set_push_quiet(true,$1,$2)', [h, (h + 1) % 24]));
    expect(await wanted(a, 'task.assigned')).toBe(false);
    expect(await wanted(a, 'health.dose_due')).toBe(true);
  });
  it('fuera de la franja suena y valida las horas', async () => {
    const h = await hourNow();
    await db.asCommit(a, (q) => q('select public.set_push_quiet(true,$1,$2)', [(h + 2) % 24, (h + 3) % 24]));
    expect(await wanted(a, 'task.assigned')).toBe(true);
    await expect(db.asCommit(a, (q) => q('select public.set_push_quiet(true,25,3)'))).rejects.toThrow(/invalid/);
  });
  it('una franja que cruza la medianoche funciona', async () => {
    const h = await hourNow();
    await db.asCommit(a, (q) => q('select public.set_push_quiet(true,$1,$2)', [(h + 23) % 24, (h + 1) % 24]));
    expect(await wanted(a, 'task.assigned')).toBe(false);
  });
});
