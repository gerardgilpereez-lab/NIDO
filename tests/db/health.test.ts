import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDb, type Db } from './harness';

let db: Db;
let hid: string, hidB: string;
let owner: string, adm: string, adult: string, adult2: string, teen: string, viewer: string, carer: string, carer2: string, stranger: string, child: string;

async function join(by: string, who: string, role: string, expires: string | null = null) {
  const code = await db.asCommit(by, async (q) =>
    (await q('select public.create_invitation($1, $2::public.household_role, 72, $3) as c', [hid, role, expires])).rows[0].c);
  await db.asCommit(who, (q) => q('select public.accept_invitation($1)', [code]));
}
const addItem = (u: string, o: { su?: string | null; sm?: string | null; kind?: string; title?: string; dose?: string | null; times?: string[]; hh?: string } = {}) =>
  db.asCommit(u, async (q) => (await q('select public.add_health_item($1,$2,$3,$4,$5,null,$6,$7::text[],null,null) as id',
    [o.hh ?? hid, o.su === undefined ? null : o.su, o.sm === undefined ? child : o.sm, o.kind ?? 'medication', o.title ?? 'Ibuprofeno', o.dose === undefined ? '5 ml' : o.dose, o.times ?? ['08:00', '20:00']])).rows[0].id as string);
const grant = (u: string, grantee: string, level: string, sm: string | null = child, su: string | null = null) =>
  db.asCommit(u, async (q) => (await q('select public.grant_health_access($1,$2,$3,$4,$5) as id', [hid, grantee, su, sm, level])).rows[0].id as string);
const today = () => new Date().toISOString().slice(0, 10);
const dose = (u: string, item: string, slot = '08:00', status = 'given', date = today()) =>
  db.asCommit(u, (q) => q('select public.log_dose($1,$2,$3,$4,null)', [item, date, slot, status]));
const rows = (u: string, sql: string, p: unknown[] = []) => db.as(u, async (q) => (await q(sql, p)).rows);

beforeAll(async () => {
  db = await startDb();
  [owner, adm, adult, adult2, teen, viewer, carer, carer2, stranger] = await Promise.all(['o', 'm', 'a', 'b', 't', 'v', 'c', 'd', 's'].map((n) => db.newUser(`${n}@x.es`, n)));
  hid = await db.asCommit(owner, async (q) => (await q("select public.create_household('Casa') as id")).rows[0].id);
  hidB = await db.asCommit(stranger, async (q) => (await q("select public.create_household('Otra') as id")).rows[0].id);
  await join(owner, adm, 'administrator'); await join(owner, adult, 'adult'); await join(owner, adult2, 'adult');
  await join(owner, teen, 'teen'); await join(owner, viewer, 'viewer');
  const soon = new Date(Date.now() + 7 * 864e5).toISOString();
  await join(owner, carer, 'caregiver_guest', soon); await join(owner, carer2, 'caregiver_guest', soon);
  child = await db.asCommit(adult, async (q) => (await q("select public.add_managed_profile($1,'Leo','child') as id", [hid])).rows[0].id);
}, 120_000);
afterAll(async () => { await db?.stop(); });

describe('salud: acceso por persona', () => {
  it('owner y administrador gestionan; los adultos ven a menores/dependientes sin gestionar; el resto, nada', async () => {
    const id = await addItem(owner);
    await addItem(adm);
    for (const u of [adult, adult2, teen, viewer, carer, stranger]) {
      await expect(addItem(u)).rejects.toThrow(/forbidden/);
      expect((await rows(u, 'select id from public.health_items where id=$1', [id])).length).toBe([adult, adult2].includes(u) ? 1 : 0);
    }
  });
  it('cada adulto/adolescente gestiona lo suyo; los demás adultos lo ven pero no lo gestionan', async () => {
    const mine = await addItem(adult, { su: adult, sm: null, kind: 'allergy', title: 'Polen', dose: null, times: [] });
    expect((await rows(adult, 'select id from public.health_items where id=$1', [mine])).length).toBe(1);
    expect((await rows(adult2, 'select id from public.health_items where id=$1', [mine])).length).toBe(1); // los adultos se ven entre sí
    await expect(addItem(adult2, { su: adult, sm: null, kind: 'note', title: 'x', dose: null, times: [] })).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(adult2, (q) => q('select public.stop_health_item($1)', [mine]))).rejects.toThrow(/forbidden/);
    for (const u of [viewer, carer, stranger]) expect((await rows(u, 'select id from public.health_items where id=$1', [mine])).length).toBe(0);
    expect((await rows(owner, 'select id from public.health_items where id=$1', [mine])).length).toBe(1);
    const teenItem = await addItem(teen, { su: teen, sm: null, kind: 'note', title: 'x', dose: null, times: [] });
    for (const u of [adult, adult2]) expect((await rows(u, 'select id from public.health_items where id=$1', [teenItem])).length).toBe(0); // el adolescente no queda a la vista de adultos
    await expect(addItem(viewer, { su: viewer, sm: null, kind: 'note', dose: null, times: [] })).rejects.toThrow(/forbidden/);
    await expect(addItem(carer, { su: carer, sm: null, kind: 'note', dose: null, times: [] })).rejects.toThrow(/forbidden/);
  });
  it('concesiones: solo owner/administrador; el cuidador ve solo lo concedido', async () => {
    const id = await addItem(owner);
    const other = await db.asCommit(owner, async (q) => (await q("select public.add_managed_profile($1,'Ana','child') as id", [hid])).rows[0].id);
    const idOther = await addItem(owner, { sm: other });
    await expect(grant(adult, carer, 'view')).rejects.toThrow(/forbidden/);
    await expect(grant(carer, carer, 'manage')).rejects.toThrow(/forbidden/);
    await grant(owner, carer, 'view');
    expect((await rows(carer, 'select id from public.health_items where id=$1', [id])).length).toBe(1);
    expect((await rows(carer, 'select id from public.health_items where id=$1', [idOther])).length).toBe(0);
    expect((await rows(carer2, 'select id from public.health_items where id=$1', [id])).length).toBe(0);
  });
  it('niveles: ver no registra, registrar no gestiona', async () => {
    const item = await addItem(owner, { title: 'Amoxicilina' });
    await grant(owner, carer, 'view');
    await expect(dose(carer, item)).rejects.toThrow(/forbidden/);
    await grant(owner, carer, 'log');
    await dose(carer, item);
    await expect(addItem(carer)).rejects.toThrow(/forbidden/);
    await expect(db.asCommit(carer, (q) => q('select public.stop_health_item($1)', [item]))).rejects.toThrow(/forbidden/);
    await grant(owner, carer, 'manage');
    await db.asCommit(carer, (q) => q('select public.stop_health_item($1)', [item]));
  });
  it('el cuidador con acceso lo pierde al revocarlo, al expirar o al ser expulsado', async () => {
    const item = await addItem(owner);
    const g = await grant(owner, carer2, 'log');
    expect((await rows(carer2, 'select id from public.health_items where id=$1', [item])).length).toBe(1);
    await db.asCommit(owner, (q) => q('select public.revoke_health_access($1)', [g]));
    expect((await rows(carer2, 'select id from public.health_items where id=$1', [item])).length).toBe(0);
    await grant(owner, carer2, 'log');
    await db.admin.query("update public.household_members set expires_at = now() - interval '1 minute' where user_id = $1", [carer2]);
    expect((await rows(carer2, 'select id from public.health_items where id=$1', [item])).length).toBe(0);
    await expect(dose(carer2, item)).rejects.toThrow(/forbidden/);
  });
  it('tomas: horario válido, una vez por franja, fechas acotadas, auditadas', async () => {
    const item = await addItem(owner, { title: 'Vitamina', times: ['09:00'] });
    await dose(owner, item, '09:00');
    await expect(dose(owner, item, '09:00')).rejects.toThrow(/duplicate|unique/);
    await expect(dose(owner, item, '10:00')).rejects.toThrow(/invalid input/);
    await expect(dose(owner, item, '09:00', 'given', '2020-01-01')).rejects.toThrow(/invalid dates/);
    await expect(dose(owner, item, '09:00', 'bad')).rejects.toThrow(/invalid input/);
    const prn = await addItem(owner, { title: 'Si fiebre', times: [] });
    await dose(owner, prn, 'prn'); await dose(owner, prn, 'prn');
    expect((await db.admin.query("select count(*)::int n from public.audit_events where action='health.dose_logged'")).rows[0].n).toBeGreaterThan(2);
  });
  it('validaciones y aislamiento entre hogares', async () => {
    await expect(addItem(owner, { times: ['25:00'] })).rejects.toThrow(/invalid input/);
    await expect(addItem(owner, { kind: 'allergy', dose: null, times: ['08:00'] })).rejects.toThrow(/invalid input/);
    await expect(addItem(owner, { kind: 'nope' })).rejects.toThrow(/invalid input/);
    await expect(addItem(owner, { hh: hidB })).rejects.toThrow(/forbidden/);
    await expect(addItem(stranger, { hh: hid })).rejects.toThrow(/forbidden/);
  });
  it('el cliente no escribe directamente; lector/otros no leen concesiones', async () => {
    await expect(db.as(owner, (q) => q("insert into public.health_items (household_id,subject_managed_id,kind,title) values ($1,$2,'note','x')", [hid, child]))).rejects.toThrow(/row-level security/);
    await grant(owner, carer, 'view');
    expect((await rows(adult, 'select id from public.health_grants')).length).toBe(0);
    expect((await rows(carer, 'select id from public.health_grants')).length).toBeGreaterThan(0);
    expect((await rows(owner, 'select id from public.health_grants')).length).toBeGreaterThan(0);
  });
  it('los datos de quien deja el hogar dejan de ser visibles para los demás', async () => {
    const leaver = await db.newUser('l@x.es', 'l');
    await join(owner, leaver, 'adult');
    const id = await addItem(leaver, { su: leaver, sm: null, kind: 'note', dose: null, times: [] });
    expect((await rows(owner, 'select id from public.health_items where id=$1', [id])).length).toBe(1);
    await db.asCommit(owner, (q) => q('select public.revoke_member($1,$2)', [hid, leaver]));
    expect((await rows(owner, 'select id from public.health_items where id=$1', [id])).length).toBe(0);
  });
  it('registro de tomas visible solo con acceso a la persona', async () => {
    const item = await addItem(owner, { title: 'Log' });
    await dose(owner, item);
    expect((await rows(adult2, 'select id from public.medication_logs where item_id=$1', [item])).length).toBe(1); // los adultos ven al menor
    expect((await rows(teen, 'select id from public.medication_logs where item_id=$1', [item])).length).toBe(0);
    expect((await rows(adm, 'select id from public.medication_logs where item_id=$1', [item])).length).toBe(1);
  });
});

describe('editar datos de salud', () => {
  const upd = (u: string, id: string, o: { title?: string; dose?: string | null; times?: string[] } = {}) =>
    db.asCommit(u, (q) => q('select public.update_health_item($1,$2,$3,$4,$5::text[],null,null)',
      [id, o.title ?? 'Editado', 'nota', o.dose === undefined ? '5 ml' : o.dose, o.times ?? ['09:00', '21:00']]));

  it('quien gestiona edita; queda auditado; quien solo ve o no ve, no', async () => {
    const id = await addItem(owner, { kind: 'medication', title: 'Jarabe', dose: '2 ml', times: ['08:00'] });
    await upd(adm, id);
    const r = (await db.admin.query('select title, dose, times from public.health_items where id=$1', [id])).rows[0];
    expect(r.title).toBe('Editado'); expect(r.dose).toBe('5 ml'); expect(r.times).toEqual(['09:00', '21:00']);
    expect((await db.admin.query("select count(*)::int n from public.audit_events where action='health.item_updated'")).rows[0].n).toBeGreaterThan(0);
    for (const u of [adult, adult2, teen, viewer, carer, stranger]) await expect(upd(u, id)).rejects.toThrow(/forbidden/);
  });
  it('valida horas y no edita datos parados; las notas no admiten dosis', async () => {
    const id = await addItem(owner, { kind: 'medication', title: 'Pastilla', dose: '1', times: ['08:00'] });
    await expect(upd(owner, id, { times: ['25:00'] })).rejects.toThrow(/invalid input/);
    const note = await addItem(owner, { kind: 'note', title: 'Nota', dose: null, times: [] });
    await expect(upd(owner, note, { dose: '3 mg', times: [] })).rejects.toThrow(/invalid input/);
    await db.asCommit(owner, (q) => q('select public.stop_health_item($1)', [id]));
    await expect(upd(owner, id)).rejects.toThrow(/forbidden/);
  });
  it('una persona edita lo suyo; un adulto no edita lo de otro adulto aunque lo vea', async () => {
    const mine = await addItem(adult, { su: adult, sm: null, kind: 'medication', title: 'Mía', dose: '1', times: ['08:00'] });
    await upd(adult, mine);
    await expect(upd(adult2, mine)).rejects.toThrow(/forbidden/);
  });
});
