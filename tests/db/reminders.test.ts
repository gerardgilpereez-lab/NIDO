import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let owner: string, adult: string, hid: string;
const count = (type: string, u?: string) =>
  db.admin.query('select count(*)::int n from public.notifications where type=$1' + (u ? ' and user_id=$2' : ''), u ? [type, u] : [type]).then((r) => r.rows[0].n);
const run = () => db.admin.query('select public.send_reminders() as n').then((r) => r.rows[0].n);

beforeAll(async () => {
  db = await startDb();
  [owner, adult] = await Promise.all(['o', 'a'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  const code = await db.asCommit(owner, async (q) => (await q("select public.create_invitation($1,'adult'::public.household_role,72,null) as c", [hid])).rows[0].c);
  await db.asCommit(adult, (q) => q('select public.accept_invitation($1)', [code]));
  // evento en 30 min con el adulto invitado
  await db.asCommit(owner, (q) => q(
    "select public.create_event($1,'Dentista',null,null,now()+interval '30 minutes',now()+interval '90 minutes',false,'household',null,$2::uuid[],'{}'::uuid[])", [hid, [adult]]));
  // evento lejano: no debe avisar
  await db.asCommit(owner, (q) => q(
    "select public.create_event($1,'Lejano',null,null,now()+interval '3 days',now()+interval '3 days 1 hour',false,'household',null,$2::uuid[],'{}'::uuid[])", [hid, [adult]]));
  // tareas
  await db.admin.query("insert into public.tasks (household_id,title,assignee_id,due_at,created_by) values ($1,'Pronto',$2,now()+interval '1 hour',$3),($1,'Vencida',$2,now()-interval '1 hour',$3),($1,'Lejana',$2,now()+interval '5 days',$3)", [hid, adult, owner]);
  // documento que caduca mañana
  const id = (await db.admin.query('select gen_random_uuid() id')).rows[0].id;
  await db.admin.query("insert into public.documents (id,household_id,title,storage_path,mime,size_bytes,expires_on,uploaded_by) values ($1,$2,'DNI',$3,'application/pdf',100,current_date+1,$4)", [id, hid, `${hid}/${id}`, owner]);
  // medicación de la propia persona, a la hora actual de Madrid
  const t = (await db.admin.query("select to_char(now() at time zone 'Europe/Madrid','HH24:MI') t")).rows[0].t;
  await db.admin.query("insert into public.health_items (household_id,subject_user_id,kind,title,dose,times,created_by) values ($1,$2,'medication','Pastilla','1',$3::text[],$2)", [hid, adult, [t]]);
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('recordatorios automáticos', () => {
  it('avisa de lo que toca y de nada más', async () => {
    await run();
    expect(await count('event.soon', adult)).toBe(1);
    expect(await count('task.due_soon', adult)).toBe(1);
    expect(await count('task.overdue', adult)).toBe(1);
    expect(await count('document.expiring', owner)).toBe(1);
    expect(await count('health.dose_due', adult)).toBe(1);
    const all = await db.admin.query("select count(*)::int n from public.notifications where type in ('event.soon','task.due_soon','task.overdue','document.expiring','health.dose_due')");
    expect(all.rows[0].n).toBe(5);
  });
  it('medicación de una persona sin cuenta: avisa a propietario y a quien puede registrar, no a quien solo ve', async () => {
    const t = (await db.admin.query("select to_char(now() at time zone 'Europe/Madrid','HH24:MI') t")).rows[0].t;
    const m = (await db.admin.query("insert into public.managed_profiles (household_id,name,kind,created_by) values ($1,'Abuelo','dependent',$2) returning id", [hid, owner])).rows[0].id;
    await db.admin.query("insert into public.health_items (household_id,subject_managed_id,kind,title,dose,times,created_by) values ($1,$2,'medication','Secreta','1',$3::text[],$4)", [hid, m, [t], owner]);
    await db.admin.query("insert into public.health_grants (household_id,grantee_id,subject_managed_id,level,granted_by) values ($1,$2,$3,'view',$4)", [hid, adult, m, owner]);
    const n = (await db.admin.query('select public.remind_managed_doses() n')).rows[0].n;
    expect(n).toBe(1);
    const rows = (await db.admin.query("select user_id, payload from public.notifications where type='health.dose_due' and payload->>'title' = 'Abuelo'")).rows;
    expect(rows.map((r) => r.user_id)).toEqual([owner]);
    // Desde el 16 de noviembre el aviso dice qué medicamento y con qué dosis (a propósito:
    // ver docs/decisiones.md y 0038_push_with_content.sql); lo que sigue sin pasar es que
    // llegue a quien solo tiene permiso de "ver" (comprobado arriba: solo avisa al dueño).
    expect(rows[0].payload.detail).toContain('Secreta');
    await db.admin.query("update public.health_grants set level='log' where grantee_id=$1", [adult]);
    await db.admin.query('select public.remind_managed_doses()');
    expect((await db.admin.query("select count(*)::int c from public.notifications where type='health.dose_due' and payload->>'title' = 'Abuelo'")).rows[0].c).toBe(2);
    await db.admin.query("delete from public.notifications where payload->>'title' = 'Abuelo'");
    await db.admin.query("delete from public.reminders_sent where ref_id in (select id from public.health_items where subject_managed_id=$1)", [m]);
    await db.admin.query("delete from public.health_items where subject_managed_id=$1", [m]);
  });
  it('no repite recordatorios al volver a ejecutarse', async () => {
    await run(); await run();
    const all = await db.admin.query("select count(*)::int n from public.notifications where type in ('event.soon','task.due_soon','task.overdue','document.expiring','health.dose_due')");
    expect(all.rows[0].n).toBe(5);
  });
  it('el aviso de medicación dice cuál y su dosis (desde el 16-nov, a propósito)', async () => {
    const r = await db.admin.query("select payload from public.notifications where type='health.dose_due' and payload->>'title' is null");
    expect(r.rows[0].payload.detail).toBe('Pastilla · 1');
  });
  it('no se puede llamar desde un cliente', async () => {
    await expect(db.asCommit(owner, (q) => q('select public.send_reminders()'))).rejects.toThrow();
  });
});

describe('recordatorios elegibles por evento', () => {
  it('respeta los minutos elegidos y solo envía el más cercano abierto', async () => {
    const ev = await db.asCommit(owner, async (q) => (await q(
      "select public.create_event($1,'Cena',null,null,now()+interval '3 hours',now()+interval '4 hours',false,'household',null,$2::uuid[],'{}'::uuid[]) as id", [hid, [adult]])).rows[0].id);
    await db.asCommit(owner, (q) => q('select public.set_event_reminders($1,$2::int[])', [ev, [30, 1440]]));
    await run();
    // 1 día antes ya está abierto (faltan 3 h), 30 min no
    const n = (await db.admin.query("select count(*)::int n from public.reminders_sent where ref_id=$1 and user_id=$2", [ev, adult])).rows[0].n;
    expect(n).toBe(1);
    await run();
    expect((await db.admin.query("select count(*)::int n from public.reminders_sent where ref_id=$1", [ev])).rows[0].n).toBe(1);
  });
  it('rechaza valores no permitidos y a quien no puede editar', async () => {
    const ev = (await db.admin.query("select id from public.events where title='Cena'")).rows[0].id;
    await expect(db.asCommit(owner, (q) => q('select public.set_event_reminders($1,$2::int[])', [ev, [7]]))).rejects.toThrow();
    await db.admin.query("update public.events set remind_minutes='{}' where id=$1", [ev]);
    await db.admin.query('delete from public.reminders_sent where ref_id=$1', [ev]);
    await run();
    expect((await db.admin.query("select count(*)::int n from public.reminders_sent where ref_id=$1", [ev])).rows[0].n).toBe(0);
  });
});

describe('eventos de todo el día', () => {
  it('avisan el mismo día una sola vez y no antes de la hora', async () => {
    const ev = (await db.asCommit(owner, (q) => q(
      "select public.create_event($1,'Excursión',null,null,date_trunc('day', now()),date_trunc('day', now()) + interval '1 day',true,'household',null,$2::uuid[],'{}'::uuid[]) as id", [hid, [adult]]))).rows[0].id;
    const early = (await db.admin.query('select public.remind_all_day_events(25) n')).rows[0].n;
    expect(early).toBe(0);
    const first = (await db.admin.query('select public.remind_all_day_events(0) n')).rows[0].n;
    expect(first).toBeGreaterThanOrEqual(1);
    const n1 = (await db.admin.query("select count(*)::int n from public.notifications where type='event.soon' and ref_id=$1 and user_id=$2", [ev, adult])).rows[0].n;
    await db.admin.query('select public.remind_all_day_events(0)');
    const n2 = (await db.admin.query("select count(*)::int n from public.notifications where type='event.soon' and ref_id=$1 and user_id=$2", [ev, adult])).rows[0].n;
    expect(n1).toBe(1); expect(n2).toBe(1);
  });
});

describe('eventos que se repiten', () => {
  it('avisan de la ocurrencia próxima, una vez, y respetan las canceladas', async () => {
    // Serie diaria que empezó hace 5 días a esta hora + 30 min: la ocurrencia de hoy es en 30 min.
    const ev = (await db.asCommit(owner, (q) => q(
      "select public.create_event($1,'Pastilla familiar',null,null,now()-interval '5 days'+interval '30 minutes',now()-interval '5 days'+interval '90 minutes',false,'household','{\"freq\":\"daily\"}'::jsonb,$2::uuid[],'{}'::uuid[]) as id", [hid, [adult]]))).rows[0].id;
    const cnt = async () => (await db.admin.query("select count(*)::int n from public.notifications where type='event.soon' and ref_id=$1 and user_id=$2", [ev, adult])).rows[0].n;
    expect((await db.admin.query('select public.remind_recurring_events() n')).rows[0].n).toBeGreaterThanOrEqual(1);
    expect(await cnt()).toBe(1);
    await db.admin.query('select public.remind_recurring_events()');
    expect(await cnt()).toBe(1);
  });
  it('una ocurrencia cancelada no avisa', async () => {
    const ev = (await db.asCommit(owner, (q) => q(
      "select public.create_event($1,'Cancelada',null,null,now()-interval '5 days'+interval '30 minutes',now()-interval '5 days'+interval '90 minutes',false,'household','{\"freq\":\"daily\"}'::jsonb,$2::uuid[],'{}'::uuid[]) as id", [hid, [adult]]))).rows[0].id;
    await db.admin.query('insert into public.event_exceptions (event_id, occurrence_index) values ($1, 5)', [ev]);
    await db.admin.query('select public.remind_recurring_events()');
    const n = (await db.admin.query("select count(*)::int n from public.notifications where type='event.soon' and ref_id=$1", [ev])).rows[0].n;
    expect(n).toBe(0);
  });
});
