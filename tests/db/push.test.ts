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
