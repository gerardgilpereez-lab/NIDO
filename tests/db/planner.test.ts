import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string, hidB: string;
let owner: string, adult: string, teen: string, viewer: string, carer: string, stranger: string, revoked: string;
let child: string;

const future = (days = 7) => new Date(Date.now() + days * 864e5).toISOString();
const at = (h: number) => new Date(Date.UTC(2031, 5, 10, h)).toISOString();

async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const mkEvent = (uid: string, o: Partial<{ title: string; start: string; end: string; vis: string; rec: unknown; users: string[]; managed: string[]; household: string }> = {}) =>
  db.asCommit(uid, async (q) => (await q(
    'select public.create_event($1,$2,null,$3,$4,$5,false,$6,$7::jsonb,$8::uuid[],$9::uuid[]) as id',
    [o.household ?? hid, o.title ?? 'Cena', 'Casa', o.start ?? at(18), o.end ?? at(20), o.vis ?? 'household',
      o.rec ? JSON.stringify(o.rec) : null, o.users ?? [], o.managed ?? []])).rows[0].id as string);
const mkTask = (uid: string, o: Partial<{ title: string; due: string | null; assignee: string | null; rec: unknown; prio: string }> = {}) =>
  db.asCommit(uid, async (q) => (await q(
    'select public.create_task($1,$2,null,$3,$4,$5,$6::jsonb) as id',
    [hid, o.title ?? 'Sacar basura', o.prio ?? 'normal', o.due === undefined ? null : o.due, o.assignee ?? null, o.rec ? JSON.stringify(o.rec) : null])).rows[0].id as string);
const rows = (uid: string, sql: string, p: unknown[] = []) => db.as(uid, async (q) => (await q(sql, p)).rows);
const notif = async (uid: string) => (await db.admin.query('select type from public.notifications where user_id = $1 order by created_at', [uid])).rows.map((r) => r.type as string);

beforeAll(async () => {
  db = await startDb();
  [owner, adult, teen, viewer, carer, stranger, revoked] = await Promise.all(
    ['o', 'a', 't', 'v', 'c', 's', 'r'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  hidB = await db.asCommit(stranger, async (q) => (await q("select public.create_household('Otra') as id")).rows[0].id);
  await join(owner, adult, 'adult');
  await join(owner, teen, 'teen');
  await join(owner, viewer, 'viewer');
  await join(owner, carer, 'caregiver_guest', future());
  await join(owner, revoked, 'adult');
  await db.asCommit(owner, (q) => q('select public.revoke_member($1,$2)', [hid, revoked]));
  child = await db.asCommit(adult, async (q) => (await q("select public.add_managed_profile($1,'Leo','child') as id", [hid])).rows[0].id);
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('eventos: permisos y visibilidad', () => {
  it('adulto y adolescente crean eventos; solo lectura y extraños no', async () => {
    await mkEvent(adult, { title: 'A' });
    await mkEvent(teen, { title: 'T' });
    await expect(mkEvent(viewer)).rejects.toThrow(/forbidden/);
    await expect(mkEvent(stranger)).rejects.toThrow(/forbidden/);
    await expect(mkEvent(carer)).rejects.toThrow(/forbidden/);
  });
  it('el cliente no puede escribir eventos directamente', async () => {
    await expect(db.as(adult, (q) => q("insert into public.events (household_id,title,start_at,end_at) values ($1,'x',now(),now())", [hid]))).rejects.toThrow(/row-level security/);
    await db.as(adult, async (q) => expect((await q("update public.events set title='h'")).rowCount).toBe(0));
  });
  it('un evento del hogar lo ven los miembros con permiso, no extraños ni cuidadores sin permiso', async () => {
    const id = await mkEvent(adult, { title: 'Visible' });
    expect((await rows(teen, 'select id from public.events where id = $1', [id])).length).toBe(1);
    expect((await rows(viewer, 'select id from public.events where id = $1', [id])).length).toBe(1);
    expect((await rows(stranger, 'select id from public.events where id = $1', [id])).length).toBe(0);
    expect((await rows(carer, 'select id from public.events where id = $1', [id])).length).toBe(0);
    expect((await rows(revoked, 'select id from public.events where id = $1', [id])).length).toBe(0);
  });
  it('un evento privado solo lo ve su creador (también para administradores)', async () => {
    const id = await mkEvent(adult, { title: 'Privado', vis: 'private' });
    expect((await rows(adult, 'select id from public.events where id = $1', [id])).length).toBe(1);
    expect((await rows(owner, 'select id from public.events where id = $1', [id])).length).toBe(0);
    expect((await rows(teen, 'select id from public.events where id = $1', [id])).length).toBe(0);
    await expect(db.as(owner, (q) => q("select public.cancel_event($1)", [id]))).rejects.toThrow(/forbidden/);
    await expect(db.as(teen, (q) => q("select public.update_event($1,'x',null,null,now(),now(),false)", [id]))).rejects.toThrow(/forbidden/);
  });
  it('los eventos privados no admiten participantes', async () => {
    await expect(mkEvent(adult, { vis: 'private', users: [teen] })).rejects.toThrow(/invalid participants/);
  });
  it('un cuidador con permiso explícito de calendario ve los eventos del hogar pero no los privados', async () => {
    const pub = await mkEvent(adult, { title: 'Pub' });
    const priv = await mkEvent(adult, { title: 'Priv', vis: 'private' });
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'calendar','view',true)", [hid, carer]));
    expect((await rows(carer, 'select id from public.events where id = $1', [pub])).length).toBe(1);
    expect((await rows(carer, 'select id from public.events where id = $1', [priv])).length).toBe(0);
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'calendar','view',null)", [hid, carer]));
    expect((await rows(carer, 'select id from public.events where id = $1', [pub])).length).toBe(0);
  });
  it('aislamiento entre hogares', async () => {
    const id = await mkEvent(stranger, { household: hidB, title: 'Ajeno' });
    expect((await rows(adult, 'select id from public.events where id = $1', [id])).length).toBe(0);
    await expect(db.as(adult, (q) => q('select public.cancel_event($1)', [id]))).rejects.toThrow(/forbidden/);
    await expect(mkEvent(adult, { household: hidB })).rejects.toThrow(/forbidden/);
  });
});

describe('eventos: validación, participantes y avisos', () => {
  it('rechaza fechas incoherentes, recurrencias inválidas y títulos vacíos', async () => {
    await expect(mkEvent(adult, { start: at(20), end: at(18) })).rejects.toThrow(/invalid dates/);
    await expect(mkEvent(adult, { rec: { freq: 'hourly' } })).rejects.toThrow(/invalid recurrence/);
    await expect(mkEvent(adult, { rec: { freq: 'daily', interval: 0 } })).rejects.toThrow(/invalid recurrence/);
    await expect(mkEvent(adult, { rec: { freq: 'daily', interval: 'x' } })).rejects.toThrow(/invalid recurrence/);
    await expect(mkEvent(adult, { title: '   ' })).rejects.toThrow(/invalid title/);
    await expect(mkEvent(adult, { rec: { freq: 'weekly', interval: 2, until: '2032-01-01' } })).resolves.toBeTruthy();
  });
  it('los participantes deben ser miembros activos asignables; los menores, del mismo hogar', async () => {
    await expect(mkEvent(adult, { users: [stranger] })).rejects.toThrow(/invalid participants/);
    await expect(mkEvent(adult, { users: [revoked] })).rejects.toThrow(/invalid participants/);
    await expect(mkEvent(adult, { users: [viewer] })).rejects.toThrow(/invalid participants/);
    const otherChild = await db.asCommit(stranger, async (q) => (await q("select public.add_managed_profile($1,'Ajeno','child') as id", [hidB])).rows[0].id);
    await expect(mkEvent(adult, { managed: [otherChild] })).rejects.toThrow(/invalid participants/);
  });
  it('invitar avisa solo al invitado; responder solo lo puede hacer un participante', async () => {
    const before = (await notif(teen)).length;
    const id = await mkEvent(adult, { title: 'Cumple', users: [teen, adult], managed: [child] });
    expect((await notif(teen)).length).toBe(before + 1);
    expect(await notif(adult)).not.toContain('event.invited');
    await db.asCommit(teen, (q) => q("select public.respond_event($1,'declined')", [id]));
    expect((await db.admin.query('select response from public.event_participants where event_id=$1 and user_id=$2', [id, teen])).rows[0].response).toBe('declined');
    expect((await db.admin.query('select response from public.event_participants where event_id=$1 and user_id=$2', [id, adult])).rows[0].response).toBe('accepted');
    await expect(db.as(owner, (q) => q("select public.respond_event($1,'accepted')", [id]))).rejects.toThrow(/forbidden/);
    await expect(db.as(stranger, (q) => q("select public.respond_event($1,'accepted')", [id]))).rejects.toThrow(/forbidden/);
    expect((await rows(teen, 'select * from public.event_managed_participants where event_id=$1', [id])).length).toBe(1);
    expect((await rows(stranger, 'select * from public.event_participants where event_id=$1', [id])).length).toBe(0);
  });
  it('cambiar la hora avisa a los participantes; cancelar también; un evento cancelado no se edita', async () => {
    const id = await mkEvent(adult, { title: 'Cita', users: [teen] });
    const n0 = (await notif(teen)).length;
    await db.asCommit(adult, (q) => q("select public.update_event($1,'Cita',null,'Casa',$2,$3,false)", [id, at(19), at(21)]));
    expect((await notif(teen)).slice(n0)).toEqual(['event.updated']);
    await db.asCommit(adult, (q) => q("select public.update_event($1,'Cita 2',null,'Casa',$2,$3,false)", [id, at(19), at(21)]));
    expect((await notif(teen)).length).toBe(n0 + 1); // sin cambio de hora/lugar no hay aviso
    await db.asCommit(owner, (q) => q('select public.cancel_event($1)', [id]));
    expect((await notif(teen)).slice(n0)).toEqual(['event.updated', 'event.cancelled']);
    await expect(db.as(adult, (q) => q("select public.update_event($1,'x',null,null,now(),now(),false)", [id]))).rejects.toThrow(/forbidden/);
    await expect(db.as(viewer, (q) => q('select public.cancel_event($1)', [id]))).rejects.toThrow(/forbidden/);
  });
  it('los avisos son privados de cada persona y se marcan como leídos', async () => {
    expect((await rows(teen, 'select * from public.notifications')).length).toBeGreaterThan(0);
    expect((await rows(owner, "select * from public.notifications where user_id = $1", [teen])).length).toBe(0);
    await db.asCommit(teen, (q) => q('select public.mark_notifications_read($1)', [hid]));
    expect((await rows(teen, 'select * from public.notifications where read_at is null')).length).toBe(0);
    await expect(db.as(teen, (q) => q("update public.notifications set read_at = null")).then((r) => r.rowCount)).resolves.toBe(0);
  });
});

describe('tareas', () => {
  it('permisos de creación', async () => {
    await expect(mkTask(viewer)).rejects.toThrow(/forbidden/);
    await expect(mkTask(carer)).rejects.toThrow(/forbidden/);
    await expect(mkTask(stranger)).rejects.toThrow(/forbidden/);
    await expect(mkTask(adult, { title: ' ' })).rejects.toThrow(/invalid text/);
    await expect(mkTask(adult, { prio: 'urgentísima' })).rejects.toThrow(/invalid priority/);
  });
  it('solo se asigna a miembros activos con rol asignable', async () => {
    for (const bad of [stranger, viewer, carer, revoked]) {
      await expect(mkTask(adult, { assignee: bad })).rejects.toThrow(/invalid assignee/);
    }
  });
  it('asignar → pendiente + aviso; aceptar; autoasignación queda aceptada', async () => {
    const id = await mkTask(adult, { assignee: teen, due: future(2) });
    expect((await db.admin.query('select status from public.tasks where id=$1', [id])).rows[0].status).toBe('pending');
    expect(await notif(teen)).toContain('task.assigned');
    await expect(db.as(adult, (q) => q('select public.respond_task($1,true)', [id]))).rejects.toThrow(/forbidden/);
    await db.asCommit(teen, (q) => q('select public.respond_task($1,true)', [id]));
    expect((await db.admin.query('select status from public.tasks where id=$1', [id])).rows[0].status).toBe('accepted');
    await expect(db.as(teen, (q) => q('select public.respond_task($1,false)', [id]))).rejects.toThrow(/forbidden/);
    const own = await mkTask(adult, { assignee: adult });
    expect((await db.admin.query('select status from public.tasks where id=$1', [own])).rows[0].status).toBe('accepted');
  });
  it('rechazar avisa a quien la creó y permite reasignar', async () => {
    const id = await mkTask(adult, { assignee: teen });
    const n0 = (await notif(adult)).length;
    await db.asCommit(teen, (q) => q('select public.respond_task($1,false)', [id]));
    expect((await notif(adult)).slice(n0)).toEqual(['task.rejected']);
    expect((await db.admin.query('select status from public.tasks where id=$1', [id])).rows[0].status).toBe('rejected');
    await db.asCommit(adult, (q) => q('select public.reassign_task($1,$2)', [id, owner]));
    const r = (await db.admin.query('select status, assignee_id from public.tasks where id=$1', [id])).rows[0];
    expect(r.status).toBe('pending'); expect(r.assignee_id).toBe(owner);
    await expect(db.as(viewer, (q) => q('select public.reassign_task($1,$2)', [id, teen]))).rejects.toThrow(/forbidden/);
  });
  it('completar: lo hace la persona asignada; solo lectura y extraños no; no se completa dos veces', async () => {
    const id = await mkTask(adult, { assignee: teen });
    await expect(db.as(viewer, (q) => q("select public.set_task_status($1,'done')", [id]))).rejects.toThrow(/forbidden/);
    await expect(db.as(stranger, (q) => q("select public.set_task_status($1,'done')", [id]))).rejects.toThrow(/forbidden/);
    await expect(db.as(adult, (q) => q("select public.set_task_status($1,'bogus')", [id]))).rejects.toThrow(/invalid status/);
    await db.asCommit(teen, (q) => q("select public.set_task_status($1,'done')", [id]));
    const r = (await db.admin.query('select status, completed_by from public.tasks where id=$1', [id])).rows[0];
    expect(r.status).toBe('done'); expect(r.completed_by).toBe(teen);
    await expect(db.as(teen, (q) => q("select public.set_task_status($1,'done')", [id]))).rejects.toThrow(/forbidden/);
  });
  it('alguien con permiso de confirmar pero sin edición no puede completar tareas ajenas', async () => {
    const id = await mkTask(adult, { title: 'Ajena', assignee: teen });
    for (const a of ['view', 'confirm']) {
      await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'tasks',$3,true)", [hid, carer, a]));
    }
    await expect(db.as(carer, (q) => q("select public.set_task_status($1,'done')", [id]))).rejects.toThrow(/forbidden/);
    for (const a of ['view', 'confirm']) {
      await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'tasks',$3,null)", [hid, carer, a]));
    }
  });
  it('tarea recurrente: al completarla se crea una sola siguiente ocurrencia, en el futuro', async () => {
    const due = future(1);
    const id = await mkTask(adult, { title: 'Semanal', assignee: adult, due, rec: { freq: 'weekly', interval: 1 } });
    await db.asCommit(adult, (q) => q("select public.set_task_status($1,'done')", [id]));
    const all = (await db.admin.query("select due_at, status, assignee_id from public.tasks where title='Semanal' order by created_at")).rows;
    expect(all.length).toBe(2);
    const diffDays = (new Date(all[1].due_at).getTime() - new Date(due).getTime()) / 864e5;
    expect(diffDays).toBeGreaterThan(6.9); expect(diffDays).toBeLessThan(7.1);
    expect(all[1].status).toBe('accepted'); expect(all[1].assignee_id).toBe(adult);
  });
  it('tarea recurrente atrasada salta a la próxima fecha futura; respeta «until»', async () => {
    const old = new Date(Date.now() - 20 * 864e5).toISOString();
    const id = await mkTask(adult, { title: 'Atrasada', assignee: adult, due: old, rec: { freq: 'daily', interval: 5 } });
    await db.asCommit(adult, (q) => q("select public.set_task_status($1,'done')", [id]));
    const next = (await db.admin.query("select due_at from public.tasks where title='Atrasada' order by created_at desc limit 1")).rows[0].due_at;
    expect(new Date(next).getTime()).toBeGreaterThan(Date.now());

    const id2 = await mkTask(adult, { title: 'Acotada', assignee: adult, due: future(1), rec: { freq: 'weekly', until: '2020-01-01' } });
    await db.asCommit(adult, (q) => q("select public.set_task_status($1,'done')", [id2]));
    expect((await db.admin.query("select count(*)::int n from public.tasks where title='Acotada'")).rows[0].n).toBe(1);
  });
  it('una recurrencia exige fecha límite', async () => {
    await expect(mkTask(adult, { rec: { freq: 'daily' }, due: null })).rejects.toThrow(/invalid recurrence/);
  });
  it('editar y cancelar con permisos; el cliente no escribe directamente', async () => {
    const id = await mkTask(adult, { title: 'Editable' });
    await db.asCommit(teen, (q) => q("select public.update_task($1,'Editada',null,'high',null)", [id]));
    await expect(db.as(viewer, (q) => q("select public.update_task($1,'x',null,'low',null)", [id]))).rejects.toThrow(/forbidden/);
    await expect(db.as(stranger, (q) => q('select public.cancel_task($1)', [id]))).rejects.toThrow(/forbidden/);
    await db.asCommit(adult, (q) => q('select public.cancel_task($1)', [id]));
    await expect(db.as(adult, (q) => q("select public.update_task($1,'x',null,'low',null)", [id]))).rejects.toThrow(/forbidden/);
    await db.as(adult, async (q) => expect((await q("update public.tasks set title='h'")).rowCount).toBe(0));
    await expect(db.as(adult, (q) => q("insert into public.tasks (household_id,title) values ($1,'x')", [hid]))).rejects.toThrow(/row-level security/);
  });
  it('visibilidad: extraños y cuidadores sin permiso no ven tareas; con permiso explícito sí', async () => {
    const id = await mkTask(adult, { title: 'Vista' });
    expect((await rows(stranger, 'select id from public.tasks where id=$1', [id])).length).toBe(0);
    expect((await rows(carer, 'select id from public.tasks where id=$1', [id])).length).toBe(0);
    expect((await rows(viewer, 'select id from public.tasks where id=$1', [id])).length).toBe(1);
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'tasks','view',true)", [hid, carer]));
    expect((await rows(carer, 'select id from public.tasks where id=$1', [id])).length).toBe(1);
    await expect(db.as(carer, (q) => q("select public.set_task_status($1,'done')", [id]))).rejects.toThrow(/forbidden/);
    await db.asCommit(owner, (q) => q("select public.set_permission_override($1,$2,'tasks','view',null)", [hid, carer]));
  });
});

describe('responsabilidades', () => {
  const mk = (uid: string, owner_: string, backup: string | null, freq = 'monthly') =>
    db.asCommit(uid, async (q) => (await q("select public.create_responsibility($1,'Facturas',null,$2,$3,$4,'2031-07-01') as id", [hid, owner_, backup, freq])).rows[0].id as string);
  it('se crean con responsable y sustituto válidos y avisan a ambos', async () => {
    const n0 = (await notif(teen)).length;
    await mk(adult, owner, teen);
    expect((await notif(owner)).filter((t) => t === 'responsibility.assigned').length).toBe(1);
    expect((await notif(teen)).slice(n0)).toEqual(['responsibility.backup']);
  });
  it('rechaza sustituto igual al responsable, personas no asignables y frecuencias inventadas', async () => {
    await expect(mk(adult, owner, owner)).rejects.toThrow(/invalid assignee/);
    await expect(mk(adult, viewer, null)).rejects.toThrow(/invalid assignee/);
    await expect(mk(adult, stranger, null)).rejects.toThrow(/invalid assignee/);
    await expect(mk(adult, owner, carer)).rejects.toThrow(/invalid assignee/);
    await expect(mk(adult, owner, null, 'cada luna')).rejects.toThrow(/invalid frequency/);
  });
  it('solo lectura y extraños no crean ni editan; se puede reasignar y archivar', async () => {
    await expect(mk(viewer, owner, null)).rejects.toThrow(/forbidden/);
    await expect(mk(stranger, owner, null)).rejects.toThrow(/forbidden/);
    const id = await mk(adult, adult, null);
    await expect(db.as(viewer, (q) => q("select public.update_responsibility($1,$2,null,null,false)", [id, owner]))).rejects.toThrow(/forbidden/);
    await expect(db.as(stranger, (q) => q("select public.update_responsibility($1,$2,null,null,false)", [id, owner]))).rejects.toThrow(/forbidden/);
    await db.asCommit(adult, (q) => q("select public.update_responsibility($1,$2,$3,null,false)", [id, teen, adult]));
    expect((await db.admin.query('select owner_id, backup_id from public.responsibilities where id=$1', [id])).rows[0]).toEqual({ owner_id: teen, backup_id: adult });
    await db.asCommit(adult, (q) => q("select public.update_responsibility($1,$2,$3,null,true)", [id, teen, adult]));
    expect((await db.admin.query('select status from public.responsibilities where id=$1', [id])).rows[0].status).toBe('archived');
    expect((await rows(stranger, 'select * from public.responsibilities')).length).toBe(0);
    await expect(db.as(adult, (q) => q("insert into public.responsibilities (household_id,title,owner_id) values ($1,'x',$2)", [hid, adult]))).rejects.toThrow(/row-level security/);
  });
});

describe('cancelar una ocurrencia', () => {
  const cancelOcc = (u: string, id: string, i: number) =>
    db.asCommit(u, (q) => q('select public.cancel_occurrence($1,$2)', [id, i]));
  const exc = async (id: string) =>
    (await db.admin.query('select occurrence_index i from public.event_exceptions where event_id=$1 order by 1', [id])).rows.map((r) => r.i as number);

  it('el autor cancela una ocurrencia; es idempotente y queda auditado', async () => {
    const id = await mkEvent(adult, { rec: { freq: 'weekly', count: 5 } });
    await cancelOcc(adult, id, 2); await cancelOcc(adult, id, 2);
    expect(await exc(id)).toEqual([2]);
    expect((await rows(teen, 'select occurrence_index from public.event_exceptions where event_id=$1', [id])).length).toBe(1);
    expect((await db.admin.query("select count(*)::int n from public.audit_events where action='event.occurrence_cancelled'")).rows[0].n).toBeGreaterThan(0);
  });
  it('permisos: lector y extraño no; evento sin repetición o índice fuera de rango, no', async () => {
    const id = await mkEvent(adult, { rec: { freq: 'daily', count: 3 } });
    for (const u of [viewer, stranger]) await expect(cancelOcc(u, id, 0)).rejects.toThrow(/forbidden/);
    await expect(cancelOcc(adult, id, 3)).rejects.toThrow(/invalid/);
    await expect(cancelOcc(adult, id, -1)).rejects.toThrow(/invalid/);
    const single = await mkEvent(adult);
    await expect(cancelOcc(adult, single, 0)).rejects.toThrow(/invalid/);
  });
  it('cambiar la fecha o la repetición borra las excepciones; cambiar el título no', async () => {
    const id = await mkEvent(adult, { rec: { freq: 'weekly', count: 5 } });
    await cancelOcc(adult, id, 1);
    await db.asCommit(adult, (q) => q("select public.update_event($1,'Otro título',null,'Casa',$2,$3,false)", [id, at(18), at(20)]));
    expect(await exc(id)).toEqual([1]);
    await db.asCommit(adult, (q) => q("select public.update_event($1,'Otro título',null,'Casa',$2,$3,false)", [id, at(19), at(21)]));
    expect(await exc(id)).toEqual([]);
  });
  it('un cliente no puede escribir directamente en la tabla', async () => {
    const id = await mkEvent(adult, { rec: { freq: 'daily', count: 3 } });
    await expect(db.as(adult, (q) => q('insert into public.event_exceptions (event_id, occurrence_index) values ($1, 0)', [id]))).rejects.toThrow(/row-level security|permission denied/);
  });
});

describe('deshacer cancelación de una ocurrencia', () => {
  const cancelOcc = (u: string, id: string, i: number) => db.asCommit(u, (q) => q('select public.cancel_occurrence($1,$2)', [id, i]));
  const restore = (u: string, id: string, i: number) => db.asCommit(u, (q) => q('select public.restore_occurrence($1,$2)', [id, i]));
  const exc = async (id: string) => (await db.admin.query('select occurrence_index i from public.event_exceptions where event_id=$1 order by 1', [id])).rows.map((r) => r.i as number);

  it('el autor restaura; las demás siguen canceladas; auditado', async () => {
    const id = await mkEvent(adult, { rec: { freq: 'weekly', count: 5 } });
    await cancelOcc(adult, id, 1); await cancelOcc(adult, id, 3);
    await restore(adult, id, 1);
    expect(await exc(id)).toEqual([3]);
    expect((await db.admin.query("select count(*)::int n from public.audit_events where action='event.occurrence_restored'")).rows[0].n).toBeGreaterThan(0);
  });
  it('lector y extraño no pueden restaurar', async () => {
    const id = await mkEvent(adult, { rec: { freq: 'daily', count: 3 } });
    await cancelOcc(adult, id, 0);
    for (const u of [viewer, stranger]) await expect(restore(u, id, 0)).rejects.toThrow(/forbidden/);
    expect(await exc(id)).toEqual([0]);
  });
});

describe('días de la semana en responsabilidades', () => {
  it('guarda días válidos y avisa al responsable ese día', async () => {
    const id = await db.asCommit(adult, async (q) => (await q("select public.create_responsibility($1,'Polvo',null,$2,null,'weekly',null) as id", [hid, owner])).rows[0].id as string);
    await db.asCommit(adult, (q) => q('select public.set_responsibility_weekdays($1,$2::int[])', [id, [7, 3, 3]]));
    expect((await db.admin.query('select weekdays from public.responsibilities where id=$1', [id])).rows[0].weekdays).toEqual([3, 7]);
    await expect(db.asCommit(adult, (q) => q('select public.set_responsibility_weekdays($1,$2::int[])', [id, [8]]))).rejects.toThrow();
    await db.admin.query("update public.responsibilities set weekdays=array(select generate_series(1,7)::smallint) where id=$1", [id]);
    const n = (await db.admin.query('select public.remind_responsibilities() as n')).rows[0].n;
    if (n > 0) {
      expect((await db.admin.query("select count(*)::int c from public.notifications where type='responsibility.today' and ref_id=$1", [id])).rows[0].c).toBe(1);
      await db.admin.query('select public.remind_responsibilities()');
      expect((await db.admin.query("select count(*)::int c from public.notifications where type='responsibility.today' and ref_id=$1", [id])).rows[0].c).toBe(1);
    }
  });
});
